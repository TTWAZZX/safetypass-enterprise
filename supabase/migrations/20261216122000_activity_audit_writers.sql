begin;

-- Internal callers construct metadata from explicit allowlists. Never forward
-- a request body, a whole record, SMTP/LINE payloads or a raw error here.
create function public.write_activity_audit(
  actor_id uuid, action_code text, target_key text, metadata jsonb
) returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.audit_logs(actor_user_id, admin_email, action, target, details)
  values(actor_id, case when actor_id is null then 'system@activity.local' else 'account' end,
    action_code, target_key, jsonb_strip_nulls(coalesce(metadata,'{}'::jsonb))::text);
exception when others then
  -- An auxiliary audit failure must not roll back a login, exam or mail delivery.
  raise warning 'Activity audit write failed (%)', sqlstate;
end;
$$;
revoke all on function public.write_activity_audit(uuid,text,text,jsonb)
  from public, anon, authenticated, service_role;

-- Only the server may submit provider outcomes. The service never accepts
-- arbitrary action names, destination addresses or provider response bodies.
create function public.service_record_notification_audit(events_param jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  item jsonb;
  flow text;
  channel text;
  audience text;
  result text;
  actor uuid;
  subject uuid;
  request_id uuid;
  recipients integer;
begin
  if jsonb_typeof(events_param) is distinct from 'array' or jsonb_array_length(events_param) > 64 then
    raise exception 'Invalid notification batch' using errcode = '22023';
  end if;
  for item in select value from jsonb_array_elements(events_param) loop
    flow := item->>'flow';
    channel := item->>'channel';
    audience := item->>'audience';
    result := case item->>'status' when 'SUCCESS' then 'SENT' when 'FAILED' then 'FAILED'
      when 'UNKNOWN' then 'UNCONFIRMED' end;
    if result is null or (channel || '/' || audience || '/' || flow) is null
      or (channel || '/' || audience || '/' || flow) not in (
        'EMAIL/ADMIN/PIN_REQUEST','LINE/GROUP/PIN_REQUEST',
        'EMAIL/APPLICANT/PIN_RESULT','EMAIL/APPLICANT/PIN_RESEND','EMAIL/ADMIN/REGISTRATION_TEST',
        'LINE/GROUP/INDUCTION','LINE/DIRECT/INDUCTION','LINE/GROUP/WORK_PERMIT','LINE/DIRECT/WORK_PERMIT',
        'LINE/GROUP/SUPPLIER_OUTSOURCE','LINE/DIRECT/SUPPLIER_OUTSOURCE',
        'LINE/ADMIN/ADMIN_NOTICE','LINE/ADMIN/ADMIN_SUPPLIER'
      ) then raise exception 'Invalid notification type' using errcode = '22023'; end if;
    actor := (item->>'actor_id')::uuid;
    subject := (item->>'user_id')::uuid;
    request_id := (item->>'request_id')::uuid;
    recipients := coalesce((item->>'count')::integer,1);
    if recipients not between 1 and 9999 then raise exception 'Invalid notification count'; end if;
    if flow in ('PIN_REQUEST','PIN_RESULT','PIN_RESEND') then
      select r.user_id into subject from public.pin_reset_requests r where r.id = request_id;
      if not found then raise exception 'Unknown PIN request'; end if;
    else
      request_id := null;
    end if;
    perform public.write_activity_audit(actor,channel || '_' || result,
      coalesce('users:' || subject::text, 'notifications'),
      jsonb_build_object('flow',flow,'audience',audience,'request_id',request_id,'target_count',recipients));
  end loop;
end;
$$;
revoke all on function public.service_record_notification_audit(jsonb) from public, anon, authenticated;
grant execute on function public.service_record_notification_audit(jsonb) to service_role;

-- Queue workers can retry the same row several times. Each completed lease
-- gives one event. A lost lease only establishes that delivery is unconfirmed.
create function public.audit_registration_delivery()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  ref text;
  flow text;
  action_code text;
begin
  flow := case old.template_key
    when 'external_registration_admin_notice' then 'REGISTRATION_ADMIN'
    when 'external_registration_applicant_received' then 'REGISTRATION_RECEIVED'
    when 'external_registration_applicant_result' then 'REGISTRATION_RESULT' end;
  if flow is null then return new; end if;
  action_code := case
    when new.claim_id is not null then 'EMAIL_UNCONFIRMED'
    when new.status = 'SENT' then 'EMAIL_SENT'
    when new.status = 'FAILED' and new.last_error = 'SMTP delivery failed' then 'EMAIL_FAILED'
    else 'EMAIL_UNCONFIRMED' end;
  select request_no into ref from public.external_access_applications
    where id = old.application_id and request_no ~ '^EXT-[0-9]{4}-[0-9]{6}$';
  perform public.write_activity_audit(null,action_code,coalesce(ref,'notifications'),
    jsonb_build_object('flow',flow,'audience',case when flow = 'REGISTRATION_ADMIN' then 'ADMIN' else 'APPLICANT' end,
      'attempt',old.attempts,'target_count',1));
  return new;
exception when others then
  raise warning 'Registration delivery audit failed (%)', sqlstate;
  return new;
end;
$$;
revoke all on function public.audit_registration_delivery() from public, anon, authenticated, service_role;
create trigger audit_registration_delivery after update of claim_id on public.external_registration_email_outbox
  for each row when (old.claim_id is not null and old.claim_id is distinct from new.claim_id)
  execute function public.audit_registration_delivery();

-- Starting an exam is a client interaction. Never treat it as proof of a
-- submitted exam, and never accept a caller-selected actor, score or outcome.
create function public.record_my_exam_start(exam_type_param text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if actor is null or exam_type_param is null or exam_type_param not in ('INDUCTION','WORK_PERMIT','SUPPLIER_OUTSOURCE') then
    raise exception 'Invalid exam' using errcode = '42501';
  end if;
  perform public.assert_my_exam_access(exam_type_param);
  if exam_type_param = 'SUPPLIER_OUTSOURCE' and not exists (
    select 1 from public.user_training_access a join public.system_config c
      on c.key='SUPPLIER_OUTSOURCE_ENABLED' and c.value='true'
    where a.user_id=actor and a.program_code='SUPPLIER_OUTSOURCE'
      and (a.access_start_date is null or a.access_start_date <= current_date)
      and (a.access_end_date is null or a.access_end_date >= current_date)
  ) then raise exception 'Not eligible for this exam' using errcode='42501'; end if;
  if public.service_acquire_api_rate_limit(
    encode(extensions.digest('exam-start:'||actor::text||':'||exam_type_param,'sha256'),'hex'),10000
  ) then
    perform public.write_activity_audit(actor,'EXAM_STARTED','users:'||actor::text,
      jsonb_build_object('exam_type',exam_type_param));
  end if;
end;
$$;
revoke all on function public.record_my_exam_start(text) from public, anon, authenticated;
grant execute on function public.record_my_exam_start(text) to authenticated;

-- The browser reports workbook creation. The existing separate, server-side
-- national ID export records remain authoritative for protected disclosures.
create function public.admin_record_directory_export(section_param text, row_count_param integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if public.is_admin() is not true then
    raise exception 'Admin access required' using errcode='42501';
  end if;
  if section_param is null or section_param not in ('VENDORS','USERS','SELECTED_USERS')
     or row_count_param is null or row_count_param not between 1 and 1048575 then
    raise exception 'Invalid export summary' using errcode='22023';
  end if;
  perform public.write_activity_audit(auth.uid(),'ADMIN_DIRECTORY_EXPORTED','directory',
    jsonb_build_object('section',section_param,'target_count',row_count_param));
end;
$$;
revoke all on function public.admin_record_directory_export(text,integer) from public, anon, authenticated;
grant execute on function public.admin_record_directory_export(text,integer) to authenticated;

commit;
