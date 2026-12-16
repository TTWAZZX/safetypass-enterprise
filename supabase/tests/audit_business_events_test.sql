begin;

do $$
declare
  reviewer constant uuid := 'bd000000-0000-4000-8000-000000000001';
  trainee constant uuid := 'bd000000-0000-4000-8000-000000000002';
  subject_key constant text := 'users:' || trainee::text;
  application_ref constant text := 'EXT-2026-000999';
  exam_id uuid;
  pass_id uuid;
  permit_id uuid;
  quiz_id uuid;
  first_revision uuid;
  report jsonb;
  choices constant jsonb := '[{"text":"hiddenprivate"}]';
begin
  assert not has_function_privilege('anon','public.audit_business_activity()','execute');
  assert not has_function_privilege('authenticated','public.audit_business_activity()','execute');
  assert not has_function_privilege('service_role','public.audit_business_activity()','execute');

  insert into auth.users(id,email,raw_user_meta_data) values
    (reviewer,'1888888811201@safetypass.com','{}'),(trainee,'1888888811202@safetypass.com','{}');
  insert into public.users(id,national_id,name,role,is_active,pdpa_agreed,national_id_hash,national_id_fingerprint)
    values (reviewer,'1888888811201','Business Audit Admin','ADMIN',true,true,
      encode(extensions.digest('1888888811201','sha256'),'hex'),
      encode(extensions.digest('1888888811201','sha256'),'hex'));
  update public.user_auth_security set pin_version = 2 where user_id = reviewer;

  perform set_config('request.jwt.claim.sub',trainee::text,true);
  perform public.complete_registration_v4('1888888811202','Business Audit User',null,30,'Thai','Audit business vendor');
  update public.users set name = 'hiddenprivate', age = 31 where id = trainee;
  update public.users set name = name where id = trainee;
  assert (select count(*) = 1 from public.audit_logs where action = 'USER_REGISTRATION_COMPLETED'
    and actor_user_id = trainee and target = subject_key and details::jsonb = '{}');
  assert (select count(*) = 1 from public.audit_logs where action = 'USER_PROFILE_UPDATED'
    and actor_user_id = trainee and target = subject_key
    and details::jsonb = '{"changed_fields":["name","age"]}');

  -- Both tables receive an entry on submission. Only one should create an audit.
  insert into public.exam_history(user_id,exam_type,score,total_questions,status) values
    (trainee,'INDUCTION',2,10,'FAILED');
  insert into public.exam_logs(user_id,exam_type,score,passed) values (trainee,'INDUCTION',2,false);
  insert into public.exam_history(user_id,exam_type,score,total_questions,status) values
    (trainee,'SUPPLIER_OUTSOURCE',18,20,'PASSED') returning id into exam_id;
  insert into public.exam_logs(user_id,exam_type,score,passed) values (trainee,'SUPPLIER_OUTSOURCE',18,true);
  assert (select count(*) = 2 from public.audit_logs where action in ('EXAM_PASSED','EXAM_FAILED')
    and actor_user_id = trainee and target = subject_key);
  assert exists(select 1 from public.audit_logs where action = 'EXAM_PASSED' and actor_user_id = trainee
    and details::jsonb = '{"exam_type":"SUPPLIER_OUTSOURCE","score":18,"total_questions":20}');
  assert exists(select 1 from public.audit_logs where action = 'EXAM_FAILED' and actor_user_id = trainee
    and details::jsonb = '{"exam_type":"INDUCTION","score":2,"total_questions":10}');

  insert into public.work_permits(user_id,permit_no,expire_date)
    values (trainee,'7123456789',now()+interval '5 days') returning id into permit_id;
  update public.work_permits set status = 'EXPIRED' where id = permit_id;
  update public.work_permits set status = 'EXPIRED' where id = permit_id;
  assert (select count(*) = 1 from public.audit_logs where action = 'WORK_PERMIT_ISSUED'
    and target = subject_key and details::jsonb = jsonb_build_object('expires_at',now()+interval '5 days'));
  assert (select count(*) = 1 from public.audit_logs where action = 'WORK_PERMIT_EXPIRED' and target = subject_key);

  insert into public.supplier_outsource_passes(user_id,exam_history_id,expires_at)
    values (trainee,exam_id,now()+interval '1 year') returning id into pass_id;
  update public.supplier_outsource_passes set status = 'REVOKED' where id = pass_id;
  insert into public.exam_history(user_id,exam_type,score,total_questions,status) values
    (trainee,'SUPPLIER_OUTSOURCE',20,20,'PASSED') returning id into exam_id;
  insert into public.supplier_outsource_passes(user_id,exam_history_id,expires_at)
    values (trainee,exam_id,now()+interval '1 year') returning id into pass_id;
  perform set_config('request.jwt.claim.sub',reviewer::text,true);
  update public.supplier_outsource_passes set status = 'REVOKED' where id = pass_id;
  update public.users set name = 'Edited by admin' where id = trainee;
  assert (select count(*) = 1 from public.audit_logs where action = 'USER_PROFILE_UPDATED' and target = subject_key);
  assert (select count(*) = 2 from public.audit_logs where action = 'SUPPLIER_PASS_ISSUED' and target = subject_key);
  assert (select count(*) = 1 from public.audit_logs where action = 'SUPPLIER_PASS_REVOKED' and target = subject_key);
  assert (select count(*) = 1 from public.audit_logs where action = 'ADMIN_SUPPLIER_PASS_REVOKED' and actor_user_id = reviewer);

  quiz_id := public.admin_save_question(null,'INDUCTION','MULTIPLE_CHOICE','hiddenprivate','hiddenprivate',choices,0,null,false);
  select id into strict first_revision from public.question_revisions where question_id = quiz_id;
  perform public.admin_save_question(quiz_id,'INDUCTION','MULTIPLE_CHOICE','edit','edit',choices,0,null,false);
  perform public.admin_save_question(quiz_id,'INDUCTION','MULTIPLE_CHOICE','edit','edit',choices,0,null,true);
  perform public.admin_save_question(quiz_id,'INDUCTION','MULTIPLE_CHOICE','edit','edit',choices,0,null,false);
  perform public.admin_restore_question_revision(quiz_id,first_revision);
  perform public.admin_delete_question(quiz_id);
  assert (select array_agg(action order by action) = array['QUESTION_CREATED','QUESTION_DELETED','QUESTION_PUBLISHED',
     'QUESTION_RESTORED','QUESTION_SAVED','QUESTION_UNPUBLISHED'] from public.audit_logs
     where actor_user_id = reviewer and target = 'questions' and details::jsonb->>'exam_type' = 'INDUCTION'
       and details::jsonb->>'question_code' = 'Q-' || upper(right(quiz_id::text,6)));
  assert exists(select 1 from public.audit_logs where action = 'QUESTION_RESTORED' and actor_user_id = reviewer
    and details::jsonb->>'revision_no' = '5');

  perform public.admin_update_system_setting('support_url','https://example.org/hiddenprivate');
  perform public.admin_update_system_setting('support_url','https://example.org/hiddenprivate');
  insert into public.system_config(key,value) values ('UNRELATED_TEST','hiddenprivate');
  assert (select count(*) = 1 from public.audit_logs where action = 'SYSTEM_SETTING_CHANGED' and actor_user_id = reviewer);
  assert exists(select 1 from public.audit_logs where action = 'SYSTEM_SETTING_CHANGED' and actor_user_id = reviewer
    and details::jsonb = '{"setting_key":"support_url"}');

  insert into public.external_access_applications (
    request_no,company_name_submitted,first_name_th,last_name_th,first_name_en,last_name_en,job_title,login_email,phone,tracking_token_hash
  ) values (application_ref,'Audit business vendor','First','Last','First','Last','Job','hiddenprivate@example.org','1234567',
    encode(extensions.digest('audit-business-test-token','sha256'),'hex'));
  update public.external_access_applications set status = 'NEED_MORE_INFO' where request_no = application_ref;
  update public.external_access_applications set status = 'SUBMITTED' where request_no = application_ref;
  update public.external_access_applications set status = 'SUBMITTED' where request_no = application_ref;
  assert (select count(*) = 1 from public.audit_logs where target = application_ref and actor_user_id is null
    and action = 'EXTERNAL_REGISTRATION_APPLICATION_SUBMITTED' and details::jsonb = '{}');
  assert (select count(*) = 1 from public.audit_logs where target = application_ref and actor_user_id is null
    and action = 'EXTERNAL_REGISTRATION_APPLICATION_RESUBMITTED' and details::jsonb = '{}');
  assert not exists(select 1 from public.audit_logs
    where (actor_user_id in (trainee,reviewer) or target = application_ref)
      and details ~ 'hiddenprivate|7123456789|1888888811202|correct_choice|choices_json|verification_token');

  -- Confirm the same rows are searchable in the admin projection.
  report := public.admin_get_audit_history('','EXAMS',trainee,status_param=>'NOT_PASSED');
  assert report->>'total' = '1' and report->>'attention_count' = '0';
  assert report->'rows'->0->'details' = '{"exam_type":"INDUCTION","score":2,"total_questions":10}';
  report := public.admin_get_audit_history('Q-' || upper(right(quiz_id::text,6)),'QUESTIONS',reviewer);
  assert report->>'total' = '6' and report->'rows'->0->>'actor_name' = 'Business Audit Admin';
  assert report::text !~ 'hiddenprivate|correct_choice|choices_json';
  assert public.admin_get_audit_history(application_ref,'REGISTRATION')->>'total' = '2';

  -- Simulate an unavailable audit destination in this rolled-back transaction.
  alter table public.audit_logs add constraint audit_business_test_offline
    check (action <> 'SYSTEM_SETTING_CHANGED') not valid;
  perform public.admin_update_system_setting('support_url','https://example.org/still-saved');
  assert (select value = 'https://example.org/still-saved' from public.system_config where key = 'support_url');
  assert (select count(*) = 1 from public.audit_logs where action = 'SYSTEM_SETTING_CHANGED' and actor_user_id = reviewer);
end;
$$;

rollback;
