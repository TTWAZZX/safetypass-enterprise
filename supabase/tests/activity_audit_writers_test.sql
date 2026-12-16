begin;

do $$
declare
  rpc text;
begin
  foreach rpc in array array['public.write_activity_audit(uuid,text,text,jsonb)',
    'public.audit_registration_delivery()', 'public.service_record_notification_audit(jsonb)'] loop
    assert not has_function_privilege('anon',rpc,'execute');
    assert not has_function_privilege('authenticated',rpc,'execute');
    assert has_function_privilege('service_role',rpc,'execute') = (rpc like '%service_record_notification_audit%');
  end loop;
  assert not has_function_privilege('anon','public.record_my_exam_start(text)','execute');
  assert has_function_privilege('authenticated','public.record_my_exam_start(text)','execute');
  assert not has_function_privilege('anon','public.admin_record_directory_export(text,integer)','execute');
end;
$$;

insert into public.users(id,national_id,name,role,is_active,pdpa_agreed) values
  ('a1220000-0000-4000-8000-000000000001','1888888812201','Audit learner','USER',true,true),
  ('a1220000-0000-4000-8000-000000000002','1888888812202','Audit reviewer','ADMIN',true,true);
update public.user_auth_security set pin_version=2 where user_id in
  ('a1220000-0000-4000-8000-000000000001','a1220000-0000-4000-8000-000000000002');
insert into public.user_training_access(user_id,program_code)
  values ('a1220000-0000-4000-8000-000000000001','CONTRACTOR');
insert into public.pin_reset_requests(id,user_id,state,contact_email,requested_at,reviewed_by,reviewed_at,expires_at)
  values ('a1220000-0000-4000-8000-000000000003','a1220000-0000-4000-8000-000000000001',
    'APPROVED','private@example.org',now()-interval '5 minutes','a1220000-0000-4000-8000-000000000002',
    now()-interval '1 minute',now()+interval '29 minutes');

set local role service_role;
do $$
declare
  request_id constant uuid := 'a1220000-0000-4000-8000-000000000003';
  reviewer constant uuid := 'a1220000-0000-4000-8000-000000000002';
  notice jsonb := jsonb_build_object('channel','EMAIL','audience','ADMIN','flow','PIN_REQUEST',
    'request_id',request_id,'status','SUCCESS','count',2,'user_id',reviewer,'email','private@example.org');
  invalid jsonb;
begin
  -- A malformed member must also roll back the valid notice before it.
  foreach invalid in array array['{}'::jsonb, jsonb_build_array(notice,notice || '{"status":"BOGUS"}'),
    jsonb_build_array(notice || '{"count":0}'),jsonb_build_array(notice || '{"channel":"LINE"}'),
    jsonb_build_array(notice - 'request_id'),jsonb_build_array(notice || jsonb_build_object('request_id',gen_random_uuid()))]
  loop
    begin
      perform public.service_record_notification_audit(invalid);
      assert false, 'Invalid notification was accepted';
    exception
      when invalid_parameter_value then null;
      when raise_exception then assert sqlerrm in ('Invalid notification count','Unknown PIN request');
    end;
  end loop;
  -- The request itself determines the subject, even if a different user_id is supplied.
  perform public.service_record_notification_audit(jsonb_build_array(notice,
    jsonb_build_object('channel','LINE','audience','GROUP','flow','PIN_REQUEST','request_id',request_id,'status','UNKNOWN'),
    jsonb_build_object('channel','EMAIL','audience','APPLICANT','flow','PIN_RESULT','request_id',request_id,
      'status','FAILED','actor_id',reviewer,'error','private provider response')));
end;
$$;
reset role;

-- Use the queue's real claim and finish functions. Reclaiming a lost lease
-- cannot establish delivery, and finishing that old lease has no effect.
do $$
declare
  app_id uuid;
  first_claim record;
  retry record;
begin
  insert into public.external_access_applications(request_no,company_name_submitted,first_name_th,last_name_th,
    first_name_en,last_name_en,job_title,login_email,phone,tracking_token_hash)
    values ('EXT-2026-122000','Test vendor','First','Last','First','Last','Job','private@example.org',
      '1234567',encode(extensions.digest('private-token','sha256'),'hex')) returning id into app_id;
  insert into public.external_registration_email_outbox(application_id,template_key,recipient_email,payload)
    values(app_id,'external_registration_applicant_result','private@example.org','{"trackingToken":"private-token"}');
  select * into strict first_claim from public.service_claim_external_registration_emails(application_id_param=>app_id);
  update public.external_registration_email_outbox set claim_expires_at=now()-interval '1 second' where id=first_claim.id;
  select * into strict retry from public.service_claim_external_registration_emails(application_id_param=>app_id);
  assert not public.service_finish_external_registration_email(first_claim.id,first_claim.lease_id,true);
  assert public.service_finish_external_registration_email(retry.id,retry.lease_id,false);
  update public.external_registration_email_outbox set next_attempt_at=now() where id=first_claim.id;
  select * into strict retry from public.service_claim_external_registration_emails(application_id_param=>app_id);
  assert public.service_finish_external_registration_email(retry.id,retry.lease_id,true);
  assert not exists(select 1 from public.audit_logs where target in
    ('EXT-2026-122000','users:a1220000-0000-4000-8000-000000000001') and details ~ 'private|@|trackingToken');
end;
$$;

set local role authenticated;
do $$
declare
  learner constant text := 'a1220000-0000-4000-8000-000000000001';
  request_key constant text := 'a1220000-0000-4000-8000-000000000003';
  exam text;
  result jsonb;
begin
  perform set_config('request.jwt.claim.sub',learner,true);
  begin
    perform public.admin_record_directory_export('USERS',1);
    assert false, 'User was able to log an admin export';
  exception when insufficient_privilege then null;
  end;
  foreach exam in array array['UNKNOWN','WORK_PERMIT','SUPPLIER_OUTSOURCE'] loop
    begin
      perform public.record_my_exam_start(exam);
      raise exception 'Disallowed exam was accepted';
    exception when insufficient_privilege then null;
    end;
  end loop;
  perform public.record_my_exam_start('INDUCTION');
  perform public.record_my_exam_start('INDUCTION');

  perform set_config('request.jwt.claim.sub','a1220000-0000-4000-8000-000000000002',true);
  begin
    perform public.admin_record_directory_export('private@example.org',1);
    assert false, 'Invalid export section was accepted';
  exception when invalid_parameter_value then null;
  end;
  perform public.admin_record_directory_export('SELECTED_USERS',3);
  result := public.admin_get_audit_history('Audit reviewer','PRIVACY');
  assert result->'rows' @> '[{"action":"ADMIN_DIRECTORY_EXPORTED","status":"SUCCESS","actor_name":"Audit reviewer",
    "details":{"target_count":3,"section":"SELECTED_USERS"}}]';
  result := public.admin_get_audit_history('Audit learner','EXAMS');
  assert result->>'total' = '1' and result#>>'{rows,0,actor_id}' = learner;
  assert result->'rows' @> '[{"action":"EXAM_STARTED","target_name":"Audit learner","details":{"exam_type":"INDUCTION"}}]';
  result := public.admin_get_audit_history(request_key,'PIN_REQUESTS');
  assert result->>'total' = '1' and result#>>'{rows,0,attention_reason}' = 'PIN_UNSENT';
  assert jsonb_array_length(result#>'{rows,0,pin,activity}') = 3;
  assert result#>'{rows,0,pin,activity}' @> '[
    {"action":"EMAIL_SENT","flow":"PIN_REQUEST","count":2},
    {"action":"LINE_UNCONFIRMED","flow":"PIN_REQUEST"},
    {"action":"EMAIL_FAILED","flow":"PIN_RESULT","actor":"Audit reviewer"}]';
  result := public.admin_get_audit_history(request_key,attention_only_param=>true);
  assert result->>'total' = '3' and result->>'attention_count' = '3';
  assert result->'rows' @> '[
    {"category":"LINE","attention_reason":"DELIVERY_UNKNOWN","status":"UNCONFIRMED"},
    {"category":"EMAIL","attention_reason":"DELIVERY_FAILED","status":"FAILED","target_name":"Audit learner"}]';
  assert result::text !~ 'private|@|188888881220[12]';
  result := public.admin_get_audit_history('EXT-2026-122000','EMAIL');
  assert result->>'total' = '3' and result->>'attention_count' = '2';
  assert result->'rows' @> '[
    {"action":"EMAIL_UNCONFIRMED","details":{"attempt":1}},
    {"action":"EMAIL_FAILED","details":{"attempt":2}},
    {"action":"EMAIL_SENT","details":{"attempt":3,"flow":"REGISTRATION_RESULT","audience":"APPLICANT"}}]';
end;
$$;
reset role;
rollback;
