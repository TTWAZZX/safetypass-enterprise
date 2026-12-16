begin;
set local time zone 'Pacific/Honolulu';

do $$
declare
  rpc constant text := 'public.admin_get_audit_history_v2(text,text,uuid,date,date,integer,integer,text[],text,boolean,text,uuid)';
  reviewer constant uuid := 'b1400000-0000-4000-8000-000000000001';
  learner constant uuid := 'b1400000-0000-4000-8000-000000000002';
  namesake constant uuid := 'b1400000-0000-4000-8000-000000000003';
  request_id constant uuid := 'b1400000-0000-4000-8000-000000000004';
  link constant text := jsonb_build_object('request_id',request_id)::text;
  midnight constant timestamptz := date_trunc('day',now(),'Asia/Bangkok');
begin
  assert not has_function_privilege('anon',rpc,'execute');
  assert has_function_privilege('authenticated',rpc,'execute');
  assert (select prosecdef and provolatile = 's' from pg_proc where oid = rpc::regprocedure);
  insert into public.users(id,national_id,name,role,is_active,pdpa_agreed) values
    (reviewer,'1888888814001','Audit reviewer','ADMIN',true,true),
    (learner,'1888888814002','ผู้ใช้ชื่อซ้ำ','USER',true,true),
    (namesake,'1888888814003','ผู้ใช้ชื่อซ้ำ','USER',true,true);
  update public.user_auth_security set pin_version=2 where user_id=reviewer;
  perform set_config('request.jwt.claim.sub',reviewer::text,true);
  perform set_config('test.before_today',(public.admin_get_audit_history_v2()->'today')::text,true);
  perform set_config('request.jwt.claim.sub','',true);

  -- One linked review, one submission only. A reviewed request counts once
  -- on the date of the review, even when it was submitted the day before.
  insert into public.pin_reset_requests(id,user_id,state,requested_at,reviewed_by,reviewed_at,mailed_at)
    values(request_id,learner,'APPROVED',midnight-interval '1 minute',reviewer,midnight,midnight);
  insert into public.pin_reset_requests(user_id,state,requested_at,contact_email)
    values(namesake,'WAITING',midnight,'private@example.org');
  insert into public.audit_logs(actor_user_id,admin_email,action,target,details,created_at) values
    (reviewer,'account','PIN_REQUEST_ACCEPTED','users:'||learner,link,midnight),
    (learner,'account','EXAM_PASSED','users:'||learner,'{"score":8}',midnight),
    (namesake,'account','EXAM_FAILED','users:'||namesake,'{"score":1}',midnight),
    (null,'system@activity.local','AUTH_LOGIN_FAILED','users:'||learner,'{"failed_attempts":3}',midnight),
    (null,'system@activity.local','AUTH_ACCOUNT_LOCKED','users:'||learner,'{}',midnight),
    (null,'system@activity.local','LINE_FAILED','users:'||learner,link,midnight),
    (reviewer,'account','EMAIL_SENT','users:'||learner,link,midnight+interval '24 hours'-interval '1 microsecond'),
    (null,'system@activity.local','EXTERNAL_REGISTRATION_APPLICATION_SUBMITTED','EXT-2026-140000','{}',midnight),
    (null,'hidden@example.org','EDIT_USER','ผู้ใช้ชื่อซ้ำ','{"note":"private"}',midnight),
    (null,'hidden@example.org','EDIT_USER',learner::text,'{}',midnight),
    (null,'hidden@example.org','EDIT_USER','users:'||learner,'{}',midnight),
    (reviewer,'account','ADMIN_TRAINING_ACCESS_GRANTED','training_access:'||learner||':CONTRACTOR','{}',midnight),
    (reviewer,'account','ADMIN_SUPPLIER_PASS_REVOKED','supplier_pass:'||learner||':'||gen_random_uuid(),'{}',midnight),
    (reviewer,'account','ADMIN_USER_UPDATED','users:'||namesake,'{}',midnight),
    (null,'hidden@example.org','ADMIN_VENDOR_UPDATED','vendors:'||learner,'{}',midnight),
    (null,'system@activity.local','AUTH_ACCOUNT_LOCKED','users:'||learner,'{}',midnight-interval '1 microsecond'),
    (null,'system@activity.local','EMAIL_FAILED','users:'||namesake,'{}',midnight+interval '24 hours');
end;
$$;

set local role authenticated;
do $$
declare
  reviewer constant uuid := 'b1400000-0000-4000-8000-000000000001';
  learner constant uuid := 'b1400000-0000-4000-8000-000000000002';
  namesake constant uuid := 'b1400000-0000-4000-8000-000000000003';
  day constant date := (now() at time zone 'Asia/Bangkok')::date;
  before_today constant jsonb := current_setting('test.before_today')::jsonb;
  summary jsonb;
  result jsonb;
  legacy jsonb;
begin
  perform set_config('request.jwt.claim.sub',learner::text,true);
  begin
    perform public.admin_get_audit_history_v2(person_param=>learner);
    raise exception 'Non-admin read audit history';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub',reviewer::text,true);
  legacy := public.admin_get_audit_history();
  result := public.admin_get_audit_history_v2();
  assert result->'actors' = legacy->'actors' and result->'total' = legacy->'total';
  assert not (legacy ? 'today') and result::text !~ 'private|@|188888881400[123]';
  summary := result->'today';
  assert summary = jsonb_build_object('date',day,
    'total',(before_today->>'total')::int+16, 'pin_requests',(before_today->>'pin_requests')::int+2,
    'notifications',(before_today->>'notifications')::int+2, 'attention',(before_today->>'attention')::int+3,
    'critical',(before_today->>'critical')::int+1);
  assert summary->'total' = public.admin_get_audit_history_v2(date_from_param=>day,date_to_param=>day)->'total';
  assert summary->'pin_requests' = public.admin_get_audit_history_v2('','PIN_REQUESTS',date_from_param=>day,date_to_param=>day)->'total';
  assert summary->'notifications' = public.admin_get_audit_history_v2('','NOTIFICATIONS',date_from_param=>day,date_to_param=>day)->'total';
  assert summary->'attention' = public.admin_get_audit_history_v2(date_from_param=>day,date_to_param=>day,attention_only_param=>true)->'total';
  assert summary->'critical' = public.admin_get_audit_history_v2('','AUTH',date_from_param=>day,date_to_param=>day,status_param=>'LOCKED')->'total';
  result := public.admin_get_audit_history_v2('No matches','PIN_REQUESTS',reviewer,day-5,day-2,2,1,
    null,'APPROVED',true,'ADMIN',learner);
  assert result->'today' = summary and result->'rows' = '[]'::jsonb;

  -- Namesakes, legacy free-text targets and vendor IDs must not cross-link.
  result := public.admin_get_audit_history_v2(person_param=>learner);
  assert result->>'total' = '9';
  assert not exists (select 1 from jsonb_array_elements(result->'rows') r
    where r->>'target_id' is distinct from learner::text or r->>'action'='EDIT_USER');
  assert public.admin_get_audit_history_v2(person_param=>namesake)->>'total' = '4';
  assert public.admin_get_audit_history_v2(person_param=>reviewer)->>'total' = '5';
  assert public.admin_get_audit_history_v2(actor_param=>learner)->>'total' = '1';
  assert public.admin_get_audit_history_v2('ผู้ใช้ชื่อซ้ำ','EXAMS')->>'total' = '2';
  result := public.admin_get_audit_history_v2('','EXAMS',actor_role_param=>' user ',person_param=>learner);
  assert result->>'total' = '1' and result->'rows' @> '[{"action":"EXAM_PASSED","actor_role":"USER"}]';
  result := public.admin_get_audit_history_v2('','PIN_REQUESTS',actor_param=>reviewer,actor_role_param=>'ADMIN',person_param=>learner);
  assert result->>'total' = '1' and result#>>'{rows,0,actor_role}' = 'ADMIN';
  assert jsonb_array_length(result#>'{rows,0,pin,activity}') = 2;
  result := public.admin_get_audit_history_v2('','PIN_REQUESTS',actor_role_param=>'APPLICANT',person_param=>namesake);
  assert result->'rows' @> '[{"action":"PIN_REQUEST_SUBMITTED","actor_role":"APPLICANT","actor_id":null}]';
  result := public.admin_get_audit_history_v2('EXT-2026-140000','REGISTRATION',actor_role_param=>'APPLICANT');
  assert result->'rows' @> '[{"actor_role":"APPLICANT","target_id":null}]';
  result := public.admin_get_audit_history_v2('','AUTH',actor_role_param=>'UNKNOWN',person_param=>learner);
  assert result->>'total' = '1' and result->'rows' @> '[{"action":"AUTH_LOGIN_FAILED","actor_role":"UNKNOWN","actor_id":null}]';
  result := public.admin_get_audit_history_v2('','NOTIFICATIONS',actor_role_param=>'SYSTEM',person_param=>learner);
  assert result->>'total' = '1' and result->'rows' @> '[{"action":"LINE_FAILED","actor_role":"SYSTEM"}]';
end;
$$;
reset role;
rollback;
