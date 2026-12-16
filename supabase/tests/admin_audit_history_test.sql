begin;

do $$
declare
  rpc constant text := 'public.admin_get_audit_history(text,text,uuid,date,date,integer,integer,text[],text,boolean)';
  reviewer constant uuid := 'aa000000-0000-4000-8000-000000000001';
  other_admin constant uuid := 'aa000000-0000-4000-8000-000000000002';
  target constant uuid := 'aa000000-0000-4000-8000-000000000003';
  vendor constant uuid := 'aa000000-0000-4000-8000-000000000004';
  request_id uuid;
begin
  assert not has_function_privilege('anon',rpc,'execute');
  assert has_function_privilege('authenticated',rpc,'execute');
  assert not has_table_privilege('authenticated','public.pin_reset_requests','select');
  insert into public.vendors(id,name,status) values (vendor,'บริษัททดสอบ','APPROVED');
  insert into auth.users(id,email,raw_user_meta_data) values
    (reviewer,'1888888811001@safetypass.com','{}'),
    (other_admin,'1888888811002@safetypass.com','{}'),
    (target,'1888888811003@safetypass.com','{}');
  insert into public.users(id,national_id,name,role,is_active,pdpa_agreed,vendor_id,national_id_hash,national_id_fingerprint)
    select id,split_part(email,'@',1),case id when reviewer then 'แอดมินหนึ่ง' when other_admin then 'Admin Two' else 'ผู้ขอทดสอบ' end,
      case when id=target then 'USER' else 'ADMIN' end, true,true,vendor,
      encode(extensions.digest(split_part(email,'@',1),'sha256'),'hex'),
      encode(extensions.digest(split_part(email,'@',1),'sha256'),'hex')
    from auth.users where id in (reviewer,other_admin,target);
  update public.user_auth_security set pin_version = 2 where user_id in (reviewer,other_admin);

  -- Exercise the real request and review producers. Each review should
  -- appear once, while the subsequent PIN activation has its own entry.
  request_id := (public.service_request_pin_reset('1888888811003','hidden@example.org')->>'id')::uuid;
  perform public.service_review_pin_request(reviewer,request_id,true);
  perform public.service_activate_admin_pin_reset(reviewer,target);
  perform public.service_pin_result_mail(reviewer,request_id,false);
  perform public.service_pin_result_mail(reviewer,request_id,true);
  -- The current state belongs to the final review, even when a different
  -- admin was previously interrupted while reviewing the same request.
  insert into public.audit_logs(actor_user_id,admin_email,action,target,details,created_at)
    values(other_admin,'hidden@example.org','PIN_REQUEST_ACCEPTED','users:'||target::text,
           jsonb_build_object('request_id',request_id)::text,now()-interval '3 minutes');
  update public.pin_reset_requests set state='CLOSED' where id=request_id;
  insert into public.pin_reset_requests(id,user_id,reviewed_by,state,reviewed_at) values
    ('abc21ddd-0000-4000-8000-000000000001',target,other_admin,'REJECTED',now());
  insert into public.pin_reset_requests(id,user_id,state,contact_email,requested_at) values
    ('abc21ddd-0000-4000-8000-000000000002',target,'WAITING','private@example.org',now()-interval '25 hours');
  insert into public.external_access_applications (
    request_no,company_name_submitted,first_name_th,last_name_th,first_name_en,last_name_en,job_title,login_email,phone,tracking_token_hash
  ) values ('EXT-2026-000001','Registration vendor','ผู้ลงทะเบียน','ทดสอบ','First','Last','Job','private@example.org','1234567',
    encode(extensions.digest('audit-history-test-token','sha256'),'hex'));
  insert into public.audit_logs(actor_user_id,admin_email,action,target,details,created_at) values
    (other_admin,'hidden@example.org','ADMIN_USER_UPDATED','users:'||target::text,
      '{"changed_fields":["role","private@example.org","name"],"note":"hidden","pin":"654321"}','2026-01-01 17:00:00+00'),
    (other_admin,'hidden@example.org','ADMIN_VENDOR_UPDATED','vendors:'||vendor::text,
      '{invalid json','2026-01-02 16:59:59+00'),
    (other_admin,'hidden@example.org','EXTERNAL_REGISTRATION_APPLICATION_APPROVED','EXT-2026-000001',
      '{"rejection_reason":"hidden"}','2026-01-02 17:00:00+00'),
    (null,'system@migration.local','DUPLICATE_AUTH_PROFILE_ARCHIVED','users:malformed-id',
      '{"changed_fields":true,"expires_at":"not-a-date"}','2026-01-01 16:59:59+00'),
    (null,'hidden@example.org','EDIT_USER','ผู้ใช้รุ่นแรก','old free text','2025-07-01 12:00:00+00'),
    (null,'hidden@example.org','VENDOR_APPROVED','Legacy Company','old free text','2025-07-01 12:00:00+00'),
    (null,'hidden@example.org','DELETE_VENDOR','1888888811003','private@example.org','2025-07-01 12:00:00+00'),
    (null,'hidden@example.org','EDIT_USER','hidden@example.org','private@example.org','2025-07-01 12:00:00+00');
end;
$$;

set local role authenticated;
do $$
declare
  approved jsonb;
  result jsonb;
  ref text;
  previous_page jsonb;
begin
  perform set_config('request.jwt.claim.sub','aa000000-0000-4000-8000-000000000003',true);
  begin
    perform public.admin_get_audit_history();
    raise exception 'Non-admin was allowed to read audit history';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub','aa000000-0000-4000-8000-000000000001',true);
  result := public.admin_get_audit_history();
  assert result::text !~ '@|188888881100[1-3]|654321|hidden';
  assert result->'actors' @> '[{"name":"แอดมินหนึ่ง"},{"name":"Admin Two"}]'::jsonb;
  assert public.admin_get_audit_history(search_param=>'hidden@example.org')->>'total' = '0';
  assert public.admin_get_audit_history(search_param=>'%')->>'total' = '0';
  assert public.admin_get_audit_history('ผู้ใช้รุ่นแรก','DIRECTORY')->>'total' = '1';
  assert public.admin_get_audit_history('legacy company','VENDORS')->>'total' = '1';
  assert public.admin_get_audit_history('registration vendor','DIRECTORY')->>'total' = '0';
  assert public.admin_get_audit_history('registration vendor','REGISTRATION')->'rows'->0->>'reference' = 'EXT-2026-000001';
  assert public.admin_get_audit_history('แอดมินหนึ่ง','PIN')->>'total' = '2';
  assert public.admin_get_audit_history('บริษัททดสอบ','PIN_REQUESTS')->>'total' = '4';
  assert public.admin_get_audit_history('ผู้ขอทดสอบ','PIN_REQUESTS',status_param=>'expired')->>'total' = '1';
  assert public.admin_get_audit_history('#abc21ddd','PIN_REQUESTS',status_param=>'REJECTED')->>'total' = '1';
  assert public.admin_get_audit_history('abc21ddd-0000-4000-8000-000000000002')->>'total' = '1';
  result := public.admin_get_audit_history('อนุมัติ',' pin_requests ',actions_param=>array['PIN_REQUEST_ACCEPTED'],status_param=>'approved');
  assert result->>'total' = '1';
  approved := result->'rows'->0;
  assert approved->>'status' = 'APPROVED';
  assert approved->>'actor_name' = 'แอดมินหนึ่ง';
  assert approved->'pin'->>'reviewer_name' = 'แอดมินหนึ่ง';
  assert approved->'pin'->>'mailed_at' is not null;
  assert approved->'pin'->>'state' = 'CLOSED';
  assert approved->>'target_name' = 'ผู้ขอทดสอบ';
  ref := approved->>'reference';
  assert length(ref) = 8;
  assert public.admin_get_audit_history('#'||ref,'PIN_REQUESTS')->>'total' = '2';
  result := public.admin_get_audit_history('#'||ref,'PIN_REQUESTS',actor_param=>'aa000000-0000-4000-8000-000000000002');
  assert result->'rows'->0->>'actor_name' = 'Admin Two';
  assert result->'rows'->0->>'status' = 'UNKNOWN' and result->'rows'->0->>'pin' is null;
  result := public.admin_get_audit_history(actor_param=>'aa000000-0000-4000-8000-000000000002',
    date_from_param=>'2026-01-02',date_to_param=>'2026-01-02',page_size_param=>1);
  assert result->>'total' = '2' and jsonb_array_length(result->'rows') = 1;
  assert result->'rows'->0->>'action' = 'ADMIN_VENDOR_UPDATED';
  previous_page := result;
  result := public.admin_get_audit_history(actor_param=>'aa000000-0000-4000-8000-000000000002',
    date_from_param=>'2026-01-02',date_to_param=>'2026-01-02',page_size_param=>1,page_param=>2);
  assert result->'rows'->0->'details' = '{"changed_fields":["role","name"]}'::jsonb;
  assert result->'rows'->0->>'id' <> previous_page->'rows'->0->>'id';
end;
$$;
reset role;
do $$
begin
  assert exists (select 1 from public.pin_reset_requests where id='abc21ddd-0000-4000-8000-000000000002'
                 and state='WAITING' and contact_email='private@example.org');
end;
$$;
rollback;
