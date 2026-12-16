begin;

-- Keep v1 available to existing clients. Daily totals and the filtered page
-- share one snapshot of the same events, including reviews matched to requests.
create function public.admin_get_audit_history_v2(
  search_param text default '',
  category_param text default 'ALL',
  actor_param uuid default null,
  date_from_param date default null,
  date_to_param date default null,
  page_param integer default 1,
  page_size_param integer default 20,
  actions_param text[] default null,
  status_param text default 'ALL',
  attention_only_param boolean default false,
  actor_role_param text default 'ALL',
  person_param uuid default null
)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  term text := lower(btrim(coalesce(search_param, '')));
  category_filter text := coalesce(nullif(upper(btrim(category_param)), ''), 'ALL');
  status_filter text := coalesce(nullif(upper(btrim(status_param)), ''), 'ALL');
  role_filter text := coalesce(nullif(upper(btrim(actor_role_param)), ''), 'ALL');
  start_time timestamptz := date_from_param::timestamp at time zone 'Asia/Bangkok';
  end_time timestamptz := (date_to_param + 1)::timestamp at time zone 'Asia/Bangkok';
  local_day date := (now() at time zone 'Asia/Bangkok')::date;
  day_start timestamptz := local_day::timestamp at time zone 'Asia/Bangkok';
  day_end timestamptz := (local_day + 1)::timestamp at time zone 'Asia/Bangkok';
  page_no integer := greatest(coalesce(page_param, 1), 1);
  page_size integer := least(greatest(coalesce(page_size_param, 20), 1), 100);
begin
  if public.is_admin() is not true then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if date_from_param > date_to_param or length(term) > 200 or cardinality(actions_param) > 150 then
    raise exception 'Invalid audit history filter' using errcode = '22023';
  end if;

  return (
    with logs as materialized (
      select l.id, l.created_at, l.actor_user_id, l.admin_email in ('system@migration.local','system@activity.local','service_role') as automatic,
        case when l.action ~ '^[A-Z][A-Z0-9_]{0,79}$' and l.action !~ '[0-9]{6}'
          then l.action else 'UNKNOWN' end as action,
        l.target,
        -- Some early entries have free text instead of structured details.
        case when l.details <> '{}' and left(ltrim(l.details), 1) = '{' and pg_input_is_valid(l.details, 'jsonb')
          then l.details::jsonb else '{}'::jsonb end as meta
      from public.audit_logs l
    ), people as not materialized (
      select id, vendor_id, role,
        case when name !~ '@|[0-9]{6}' and length(regexp_replace(name,'[^0-9]','','g')) < 13
          then nullif(left(btrim(name), 150), '') end as name
      from public.users
    ), actors as (
      -- Resolve by stored IDs only. A masked login address might match several people.
      select p.id, p.name
      from people p join (
        select actor_user_id as id from logs
        union select reviewed_by from public.pin_reset_requests
      ) ids on ids.id = p.id
      where p.name is not null
    ), latest_reviews as (
      -- Activation can be retried by a different admin. Keep earlier actions
      -- as individual logs without attributing a later success to them.
      select distinct on (meta->>'request_id', target)
        id, meta->>'request_id' as request_id, target
      from logs
      where action in ('PIN_REQUEST_ACCEPTED','PIN_REQUEST_REJECTED')
      order by meta->>'request_id', target, created_at desc nulls last, id desc
    ), requests as (
      select r.id, r.user_id, r.requested_at, r.reviewed_by, r.reviewed_at, r.expires_at,
             r.mail_attempt_at, r.mailed_at, r.state, review.id as log_id
      from public.pin_reset_requests r
      left join latest_reviews review on review.request_id = r.id::text and review.target = 'users:' || r.user_id::text
    ), request_activity as materialized (
      -- No provider payloads, addresses, PINs or arbitrary activity metadata.
      select l.meta->>'request_id' as request_id, l.target,
        jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
          'at',l.created_at,'action',l.action,'actor',p.name,
          'flow',case when l.meta->>'flow' in ('PIN_REQUEST','PIN_RESULT','PIN_RESEND') then l.meta->>'flow' end,
          'count',case when l.meta->>'target_count' ~ '^[0-9]{1,4}$' then (l.meta->>'target_count')::integer end
        )) order by l.created_at, l.id) as activity,
        bool_or(l.action='PIN_REQUEST_EXPIRED') as expired
      from logs l left join people p on p.id = l.actor_user_id
      where l.meta ? 'request_id' and l.action in ('AUTH_TEMP_PIN_SUCCEEDED','PIN_CHANGED',
        'PIN_REQUEST_EXPIRED','PIN_REQUEST_CLOSED','EMAIL_SENT','EMAIL_UNCONFIRMED','EMAIL_FAILED',
        'LINE_SENT','LINE_UNCONFIRMED','LINE_FAILED')
      group by l.meta->>'request_id', l.target
    ), events as (
      -- A review already represents its request. Include pending requests and
      -- reviews missing a log exactly once. Keep every separate PIN activation.
      select coalesce(l.id, r.id)::text as id,
        coalesce(l.created_at, r.reviewed_at, r.requested_at) as created_at,
        coalesce(l.actor_user_id, r.reviewed_by) as actor_id, l.automatic,
        coalesce(l.action, case
          when r.state = 'REJECTED' then 'PIN_REQUEST_REJECTED'
          when r.reviewed_at is not null then 'PIN_REQUEST_ACCEPTED'
          else 'PIN_REQUEST_SUBMITTED' end) as action,
        l.meta, l.target, r.user_id, r.requested_at, r.reviewed_by, r.reviewed_at,
        r.expires_at, r.mail_attempt_at, r.mailed_at, r.state, ra.activity, ra.expired,
        -- Early directory writers used a display name instead of a UUID.
        -- Permit only short human-readable names on those specific actions.
        case when l.action in ('CREATE_USER','EDIT_USER','DELETE_USER','VENDOR_APPROVED','VENDOR_REJECTED',
               'CREATE_VENDOR','DELETE_VENDOR','EDIT_VENDOR','RESET_TRAINING','BAN_USER','UNBAN_USER')
            and l.target collate "C" ~ '^[A-Za-zก-๙0-9 .&()/_''-]{1,150}$'
            and length(regexp_replace(l.target,'[^0-9]','','g')) < 6
            and not pg_input_is_valid(l.target,'uuid')
          then nullif(btrim(l.target), '') end as legacy_name,
        coalesce(r.id::text,case when pg_input_is_valid(l.meta->>'request_id','uuid') then l.meta->>'request_id' end) as request_key,
        case
          when r.id is not null then upper(left(r.id::text, 8))
          when l.action ~ '^(EXTERNAL_REGISTRATION_APPLICATION_|EMAIL_)' and l.target ~ '^EXT-[0-9]{4}-[0-9]{6}$' then l.target
          when l.action ~ '^QUESTION_' and l.meta->>'question_code' ~ '^Q-[A-F0-9]{6}$' then l.meta->>'question_code'
          when l.action ~ '^(PIN_|EMAIL_|LINE_|AUTH_TEMP_PIN_)'
            and pg_input_is_valid(l.meta->>'request_id','uuid')
            then upper(left((l.meta->>'request_id')::uuid::text, 8))
        end as reference
      from logs l full join requests r on l.id = r.log_id
      left join request_activity ra on ra.request_id=r.id::text and ra.target='users:'||r.user_id::text
    ), scoped as (
      select e.*, created_at >= day_start and created_at < day_end as is_today,
        (actor_param is null or actor_id = actor_param)
          and (start_time is null or created_at >= start_time)
          and (end_time is null or created_at < end_time) as in_scope,
        action in ('PIN_REQUEST_ACCEPTED','PIN_REQUEST_REJECTED','PIN_REQUEST_SUBMITTED') as is_pin_request
      from events e
    ), classified as materialized (
      -- Compute category and result once, before looking up the names
      -- used by the search, filters and display.
      select e.*,
        case
          when action in ('AUTH_LOGIN_SUCCEEDED','AUTH_LOGIN_FAILED','AUTH_ACCOUNT_LOCKED','AUTH_TEMP_PIN_SUCCEEDED') then 'AUTH'
          when starts_with(action,'EMAIL_') then 'EMAIL'
          when starts_with(action,'LINE_') then 'LINE'
          when starts_with(action,'EXAM_') then 'EXAMS'
          when starts_with(action,'QUESTION_') then 'QUESTIONS'
          when starts_with(action,'WORK_PERMIT_') then 'ACCESS'
          when action ~ '(^|_)PIN_' then 'PIN'
          when action ~ 'NATIONAL_ID|^EXPORT$|^ADMIN_DIRECTORY_EXPORTED$' then 'PRIVACY'
          when action ~ 'REGISTRATION_' then 'REGISTRATION'
          when action ~ 'TRAINING|SUPPLIER|INDUCTION' then 'ACCESS'
          when action ~ 'VENDOR' then 'VENDORS'
          when action = 'ADMIN_USER360_FEATURE_TOGGLED' then 'SYSTEM'
          when action ~ 'USER|AUTH_PROFILE' then 'USERS'
          else 'SYSTEM'
        end as category,
        case
          when action = 'AUTH_ACCOUNT_LOCKED' then 'LOCKED'
          when action = 'AUTH_LOGIN_FAILED' then 'FAILED'
          when action = 'EXAM_FAILED' then 'NOT_PASSED'
          when action = 'EXAM_PASSED' then 'PASSED'
          when action ~ '_UNCONFIRMED$' then 'UNCONFIRMED'
          when action ~ '_EXPIRED$' or (expired and expires_at is null) then 'EXPIRED'
          when action in ('EMAIL_SENT','LINE_SENT','PIN_CHANGED','PIN_SETUP_COMPLETED','AUTH_LOGIN_SUCCEEDED',
            'AUTH_TEMP_PIN_SUCCEEDED','EXAM_STARTED','SYSTEM_SETTING_CHANGED','USER_REGISTRATION_COMPLETED',
            'USER_PROFILE_UPDATED','WORK_PERMIT_ISSUED','WORK_PERMIT_REVOKED','SUPPLIER_PASS_ISSUED',
            'SUPPLIER_PASS_REVOKED') or action ~ '^QUESTION_' then 'SUCCESS'
          when action = 'PIN_REQUEST_REJECTED' or action ~ '_(REJECTED|DENIED)$' then 'REJECTED'
          when action = 'PIN_REQUEST_ACCEPTED' and state is null then 'UNKNOWN'
          when state in ('WAITING','PROCESSING') and requested_at <= now() - interval '24 hours' then 'EXPIRED'
          when state = 'APPROVED' or expires_at is not null or action ~ '_APPROVED$' then 'APPROVED'
          when state is not null then state
          when action ~ '_(FAILED|RECOVERY_REQUIRED|ROLLED_BACK)$' then 'FAILED'
          when action ~ '_(CANCELLED|CLOSED)$' then 'CLOSED'
          when action ~ '_(UNDER_REVIEW|PREPARED)$' then 'PROCESSING'
          when action ~ '_NEED_MORE_INFO$' then 'WAITING'
          when action ~ '^(ADMIN_|EXTERNAL_REGISTRATION_|USER_PIN_RESET|LEGACY_AUTH_PROFILE_|ORPHANED_AUTH_PROFILE_|DUPLICATE_AUTH_PROFILE_)'
            or action in ('CREATE_USER','EDIT_USER','DELETE_USER','BAN_USER','UNBAN_USER','DELETE_VENDOR',
                          'EDIT_VENDOR','CREATE_VENDOR','RESET_TRAINING','EXPORT') then 'SUCCESS'
          else 'UNKNOWN'
        end as status,
        case when position(':' in target) > 0 then split_part(target, ':', 2) else target end as target_key
      from scoped e
      where is_today or (in_scope and (category_filter <> 'PIN_REQUESTS' or is_pin_request))
    ), flagged as materialized (
      -- These are historical review markers, not claims of a breach.
      select c.*, category in ('LINE','EMAIL') as is_notification, case
        when action='AUTH_ACCOUNT_LOCKED' then 'ACCOUNT_LOCKED'
        when action='AUTH_LOGIN_FAILED' and meta->>'failed_attempts' in ('3','4') then 'REPEATED_FAILURE'
        when category in ('LINE','EMAIL') and status='FAILED' then 'DELIVERY_FAILED'
        when category in ('LINE','EMAIL') and status='UNCONFIRMED' then 'DELIVERY_UNKNOWN'
        when action ~ '_(RECOVERY_REQUIRED|ROLLED_BACK)$' then 'RECOVERY'
        when action ~ '^ADMIN_NATIONAL_ID_.*_DENIED$' then 'ACCESS_DENIED'
        when status='PROCESSING' and state='PROCESSING' and reviewed_at < now()-interval '2 minutes' then 'PIN_STALLED'
        when state='APPROVED' and mailed_at is null and coalesce(mail_attempt_at,reviewed_at) < now()-interval '30 seconds'
          and expires_at > now() then 'PIN_UNSENT'
      end as attention_reason from classified c
    ), daily as (
      select jsonb_build_object(
        'date', local_day, 'total', count(*),
        'pin_requests', count(*) filter (where is_pin_request),
        'notifications', count(*) filter (where is_notification),
        'attention', count(*) filter (where attention_reason is not null),
        'critical', count(*) filter (where action = 'AUTH_ACCOUNT_LOCKED')
      ) as summary
      from flagged where is_today
    ), selected as (
      -- Never turn a display name (even one resembling a UUID) into a user
      -- link. Only the two profile repair writers use bare user UUIDs.
      select c.*, coalesce(c.user_id, case
        when c.category in ('USERS','PIN','ACCESS','PRIVACY','AUTH','EMAIL','LINE','EXAMS','REGISTRATION')
          and c.action not in ('CREATE_USER','EDIT_USER','DELETE_USER','RESET_TRAINING','BAN_USER','UNBAN_USER')
          and pg_input_is_valid(c.target_key,'uuid')
          and (c.target = 'users:' || c.target_key
            or (c.category = 'ACCESS' and split_part(c.target,':',1) in ('training_access','supplier_pass'))
            or (c.target = c.target_key and c.action in ('ORPHANED_AUTH_PROFILE_REPAIRED','DUPLICATE_AUTH_PROFILE_ARCHIVED')))
          then c.target_key::uuid end) as target_id
      from flagged c
      where c.in_scope
        and (category_filter = 'ALL' or c.category = category_filter
          or (category_filter = 'PIN_REQUESTS' and c.is_pin_request)
          or (category_filter = 'NOTIFICATIONS' and c.is_notification)
          or (category_filter = 'DIRECTORY' and c.category in ('USERS','VENDORS','PIN','PRIVACY','ACCESS','AUTH')))
        and (status_filter = 'ALL' or c.status = status_filter)
    ), named as (
      -- Roles are current profile roles, not historical assertions. An
      -- unsuccessful login never identifies the person who tried to sign in.
      select c.*, a.name as profile_name,
        case when c.action='AUTH_LOGIN_FAILED' then 'UNKNOWN'
          when a.role in ('ADMIN','USER') then a.role
          when c.actor_id is not null then 'UNKNOWN'
          when c.action in ('PIN_REQUEST_SUBMITTED','EXTERNAL_REGISTRATION_APPLICATION_SUBMITTED',
            'EXTERNAL_REGISTRATION_APPLICATION_RESUBMITTED') then 'APPLICANT'
          when c.automatic then 'SYSTEM' else 'UNKNOWN' end as actor_role,
        coalesce(u.name, case when c.category in ('USERS','ACCESS') then c.legacy_name end,
          concat_ws(' ', app.first_name_th, app.last_name_th)) as subject,
        coalesce(app.company_name_submitted, v.name, case when c.category = 'VENDORS' then c.legacy_name end) as company,
        reviewer.name as reviewer_name
      from selected c
      left join people a on a.id = c.actor_id
      left join people reviewer on reviewer.id = c.reviewed_by
      left join people u on u.id = c.target_id
      left join public.vendors v on v.id = case
        when c.category = 'VENDORS' and pg_input_is_valid(c.target_key,'uuid') then c.target_key::uuid
        else u.vendor_id end
      left join public.external_access_applications app on c.category in ('REGISTRATION','EMAIL') and app.request_no = c.reference
      where person_param is null or c.actor_id = person_param or c.target_id = person_param
    ), display_rows as (
      select id, created_at, action, category, status, actor_id, actor_role, target_id,
        case when action='AUTH_LOGIN_FAILED' then 'ไม่ทราบผู้พยายามเข้าสู่ระบบ'
          when actor_role='APPLICANT' then 'ผู้ยื่นคำขอ'
          when actor_role='SYSTEM' then 'ระบบอัตโนมัติ' else profile_name end as actor_name,
        case when subject !~ '@|[0-9]{6}' and length(regexp_replace(subject,'[^0-9]','','g')) < 13
          then nullif(left(btrim(subject), 250), '') end as target_name,
        case when company !~ '@|[0-9]{6}' and length(regexp_replace(company,'[^0-9]','','g')) < 13
          then nullif(left(btrim(company), 200), '') end as vendor_name,
        reference, request_key, meta, requested_at, reviewed_at, reviewer_name, expires_at, mail_attempt_at, mailed_at, state,
        attention_reason,activity
      from named
      where role_filter = 'ALL' or actor_role = role_filter
    ), filtered as materialized (
      -- Search only displayed values. Translated action labels are resolved
      -- to their canonical codes by the client. Treat SQL wildcards literally.
      select * from display_rows
      where (term = '' and coalesce(cardinality(actions_param), 0) = 0)
        or action = any(actions_param)
        or (term <> '' and (
          strpos(lower(concat_ws(' ', actor_name, target_name, vendor_name, action)), term) > 0
          or strpos(lower('#' || reference), term) > 0
          or request_key = ltrim(term, '#')
        ))
    ), visible as (
      select * from filtered where not coalesce(attention_only_param,false) or attention_reason is not null
    ), page_rows as (
      select * from visible order by created_at desc nulls last, id desc
      limit page_size offset (page_no::bigint - 1) * page_size
    ), safe_rows as (
      -- Explicit allowlist. Free-text reasons, raw targets, contact addresses,
      -- national IDs and credential metadata must never reach the browser.
      select id, created_at, action, category, status, actor_id, actor_name, actor_role, target_id, target_name, vendor_name, reference, attention_reason,
        jsonb_strip_nulls(jsonb_build_object(
          'flow', case when meta->>'flow' in ('PIN_REQUEST','PIN_RESULT','PIN_RESEND','INDUCTION','WORK_PERMIT',
            'SUPPLIER_OUTSOURCE','ADMIN_NOTICE','ADMIN_SUPPLIER','REGISTRATION_TEST','REGISTRATION_ADMIN',
            'REGISTRATION_RECEIVED','REGISTRATION_RESULT') then meta->>'flow' end,
          'audience', case when meta->>'audience' in ('ADMIN','APPLICANT','GROUP','DIRECT','USER') then meta->>'audience' end,
          'attempt', case when meta->>'attempt' ~ '^[0-9]{1,3}$' then (meta->>'attempt')::integer end,
          'failed_attempts', case when meta->>'failed_attempts' ~ '^[0-9]{1,3}$' then (meta->>'failed_attempts')::integer end,
          'locked_until', case when meta->>'locked_until' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T'
            and pg_input_is_valid(meta->>'locked_until','timestamptz') then (meta->>'locked_until')::timestamptz end,
          'exam_type', case when meta->>'exam_type' in ('INDUCTION','WORK_PERMIT','SUPPLIER_OUTSOURCE') then meta->>'exam_type' end,
          'score', case when meta->>'score' ~ '^[0-9]{1,4}$' then (meta->>'score')::integer end,
          'total_questions', case when meta->>'total_questions' ~ '^[0-9]{1,4}$' then (meta->>'total_questions')::integer end,
          'revision_no', case when meta->>'revision_no' ~ '^[0-9]{1,5}$' then (meta->>'revision_no')::integer end,
          'setting_key', case when meta->>'setting_key' in ('PASSING_SCORE_INDUCTION','PASSING_SCORE_WORK_PERMIT',
            'PASSING_SCORE_SUPPLIER_OUTSOURCE','SUPPLIER_OUTSOURCE_VALIDITY_DAYS','SUPPLIER_OUTSOURCE_ENABLED',
            'REGISTRATION_INVITATION_REQUIRED','manual_url','support_url') then meta->>'setting_key' end,
          'enabled', case when jsonb_typeof(meta->'enabled') = 'boolean' then meta->'enabled' end,
          'changed_fields', (select jsonb_agg(field) from jsonb_array_elements_text(
             case when jsonb_typeof(meta->'changed_fields') = 'array' then meta->'changed_fields' else '[]'::jsonb end
           ) field where field in ('name','age','date_of_birth','nationality','vendor_id','role','is_active',
             'induction_expiry','pdpa_agreed','status','programs','participant_type','work_type',
             'access_start_date','access_end_date','program_code','passed_at','expires_at','email','phone',
             'is_enabled','is_archived','archived_at','granted_at','revoked_at','reason','avatar_url')),
          'program_code', case when meta->>'program_code' in ('CONTRACTOR','SUPPLIER_OUTSOURCE') then meta->>'program_code' end,
          'report', case when meta->>'report' in ('CONTRACTOR','SUPPLIER_OUTSOURCE') then meta->>'report' end,
          'section', case when meta->>'section' in ('USERS','VENDORS','SELECTED_USERS') then meta->>'section' end,
          'target_count', case when meta->>'target_count' ~ '^[0-9]{1,5}$'
            or (action='ADMIN_DIRECTORY_EXPORTED' and meta->>'target_count' ~ '^[0-9]{6,7}$')
            then (meta->>'target_count')::integer end,
          'expires_in_hours', case when meta->>'expires_in_hours' = '24' then 24 end,
          'expires_at', case when meta->>'expires_at' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T'
            and pg_input_is_valid(meta->>'expires_at','timestamptz') then (meta->>'expires_at')::timestamptz end
        )) as details,
        case when state is not null then jsonb_build_object(
          'requested_at', requested_at, 'reviewed_at', reviewed_at, 'reviewer_name', reviewer_name,
          'expires_at', expires_at, 'mail_attempt_at', mail_attempt_at, 'mailed_at', mailed_at, 'state', state,
          'activity',coalesce(activity,'[]'::jsonb)
        ) end as pin
      from page_rows
    )
    select jsonb_build_object(
      'page', page_no, 'page_size', page_size, 'total', (select count(*) from visible),
      'today', (select summary from daily),
      'attention_count', (select count(*) from filtered where attention_reason is not null),
      'rows', coalesce((select jsonb_agg(to_jsonb(s) order by created_at desc nulls last, id desc) from safe_rows s), '[]'::jsonb),
      'actors', coalesce((select jsonb_agg(to_jsonb(a) order by name, id) from actors a), '[]'::jsonb)
    )
  );
end;
$$;

revoke all on function public.admin_get_audit_history_v2(text,text,uuid,date,date,integer,integer,text[],text,boolean,text,uuid)
  from public, anon, authenticated;
grant execute on function public.admin_get_audit_history_v2(text,text,uuid,date,date,integer,integer,text[],text,boolean,text,uuid)
  to authenticated;

commit;
