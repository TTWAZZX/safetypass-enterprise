begin;

do $$
declare
  owner_id constant uuid := 'a1230000-0000-4000-8000-000000000001';
  reviewer constant uuid := 'a1230000-0000-4000-8000-000000000002';
  nid constant text := '1888888812301';
  subject constant text := 'users:' || owner_id::text;
  claim_id uuid;
  attempt jsonb;
  rpc text;
begin
  foreach rpc in array array[
    'public.record_auth_login_failure(text)', 'public.record_auth_login_success(text,integer)',
    'public.complete_auth_pin_change(uuid,text)', 'public.audit_auth_event()', 'public.audit_pin_request_closure()'
  ] loop
    assert not has_function_privilege('anon', rpc, 'EXECUTE');
    assert not has_function_privilege('authenticated', rpc, 'EXECUTE');
    if rpc not like 'public.audit_%' then
      assert has_function_privilege('service_role', rpc, 'EXECUTE');
    end if;
  end loop;
  assert not has_table_privilege('authenticated','public.user_auth_security','UPDATE');
  assert not has_table_privilege('authenticated','public.pin_reset_requests','UPDATE');

  insert into auth.users(id, email, raw_user_meta_data) values
    (owner_id, nid || '@safetypass.com', '{}'), (reviewer, '1888888812302@safetypass.com', '{}');
  insert into public.users(id,national_id,name,role,pdpa_agreed,is_active,national_id_hash,national_id_fingerprint)
    select id,split_part(email,'@',1),'Audit test',case when id=reviewer then 'ADMIN' else 'USER' end,
           true,true,encode(extensions.digest(split_part(email,'@',1),'sha256'),'hex'),
           encode(extensions.digest(split_part(email,'@',1),'sha256'),'hex')
    from auth.users where id in (owner_id,reviewer);
  update public.user_auth_security set pin_version=2 where user_id=reviewer;
  perform set_config('safetypass.auth_event','idle',true);

  -- Only counted attempts can produce a login failure. Neither a random ID
  -- nor another submission while locked should create a new activity.
  perform public.record_auth_login_failure('1888888812303');
  assert not exists(select 1 from public.audit_logs where action='AUTH_LOGIN_FAILED');
  for i in 1..5 loop
    attempt := public.record_auth_login_failure(nid);
    assert (attempt->>'failed_attempts')::integer = i;
  end loop;
  assert (attempt->>'locked_until')::timestamptz = now() + interval '15 minutes';
  perform public.record_auth_login_failure(nid);
  assert current_setting('safetypass.auth_event') = 'idle';
  assert (select count(*) from public.audit_logs where target=subject and action='AUTH_LOGIN_FAILED') = 5;
  assert (select count(*) from public.audit_logs where target=subject and action='AUTH_ACCOUNT_LOCKED'
            and (details::jsonb->>'locked_until')::timestamptz = now() + interval '15 minutes'
            and (details::jsonb->>'failed_attempts')::integer = 5) = 1;
  assert not exists(select 1 from public.audit_logs where target=subject and actor_user_id is not null
                    and action in ('AUTH_LOGIN_FAILED','AUTH_ACCOUNT_LOCKED'));

  update public.user_auth_security set failed_attempts=0, last_failed_at=null, locked_until=null,
    pin_setup_required=true where user_id=owner_id;
  update public.users set last_login=now() where id=owner_id;
  assert not exists(select 1 from public.audit_logs where target=subject and action='AUTH_LOGIN_SUCCEEDED');
  perform public.complete_auth_pin_change(owner_id,nid);
  assert current_setting('safetypass.auth_event') = 'idle';
  assert (select count(*) from public.audit_logs where target=subject and action='PIN_SETUP_COMPLETED'
          and actor_user_id=owner_id) = 1;
  -- Successful consecutive logins both count, even with no changes to the counters.
  perform public.record_auth_login_success(nid,2);
  perform public.record_auth_login_success(nid,2);
  assert current_setting('safetypass.auth_event') = 'idle';
  perform public.complete_auth_pin_change(owner_id,nid);
  assert (select count(*) from public.audit_logs where target=subject and action='PIN_CHANGED'
          and actor_user_id=owner_id) = 1;

  claim_id := (public.service_request_pin_reset(nid,'private@example.org')->>'id')::uuid;
  update public.pin_reset_requests set requested_at=now()-interval '25 hours' where id=claim_id;
  perform public.service_list_pin_requests(reviewer);
  perform public.service_list_pin_requests(reviewer);
  assert (select count(*) from public.audit_logs where target=subject and action='PIN_REQUEST_EXPIRED'
          and actor_user_id is null and details::jsonb->>'request_id'=claim_id::text) = 1;

  -- A manual reset replaces a waiting request without approving it.
  claim_id := (public.service_request_pin_reset(nid,'private@example.org')->>'id')::uuid;
  perform public.service_begin_admin_pin_reset(reviewer,owner_id);
  perform public.service_activate_admin_pin_reset(reviewer,owner_id);
  assert exists(select 1 from public.audit_logs where target=subject and action='PIN_REQUEST_CLOSED'
                and actor_user_id is null and details::jsonb->>'request_id'=claim_id::text);
  perform public.complete_auth_pin_change(owner_id,nid);
  update public.pin_reset_requests set requested_at=now()-interval '10 minutes' where id=claim_id;

  claim_id := (public.service_request_pin_reset(nid,'private@example.org')->>'id')::uuid;
  perform public.service_review_pin_request(reviewer,claim_id,true);
  perform public.service_activate_admin_pin_reset(reviewer,owner_id);
  perform public.record_auth_login_success(nid,2);
  perform public.complete_auth_pin_change(owner_id,nid);
  assert (select count(*) from public.audit_logs where target=subject and action='AUTH_TEMP_PIN_SUCCEEDED'
          and actor_user_id=owner_id and details::jsonb->>'request_id'=claim_id::text) = 1;
  assert (select count(*) from public.audit_logs where target=subject and action='PIN_CHANGED'
          and actor_user_id=owner_id and details::jsonb->>'request_id'=claim_id::text) = 1;
  assert (select count(*) from public.audit_logs where target=subject and action='AUTH_LOGIN_SUCCEEDED'
          and actor_user_id=owner_id) = 2;
  assert not exists(select 1 from public.audit_logs where target=subject and action='PIN_REQUEST_CLOSED'
                    and details::jsonb->>'request_id'=claim_id::text);
  assert not exists(select 1 from public.audit_logs where target=subject and details ~ '188888881230[12]|@');

  perform set_config('request.jwt.claim.sub',reviewer::text,true);
  attempt := public.admin_get_audit_history(category_param=>'AUTH',attention_only_param=>true);
  assert attempt->>'total'='3' and attempt->>'attention_count'='3';
  assert attempt->'rows' @> '[
    {"attention_reason":"ACCOUNT_LOCKED","status":"LOCKED","actor_name":"ระบบอัตโนมัติ","details":{"failed_attempts":5}},
    {"attention_reason":"REPEATED_FAILURE","status":"FAILED","actor_name":"ไม่ทราบผู้พยายามเข้าสู่ระบบ","details":{"failed_attempts":3}},
    {"attention_reason":"REPEATED_FAILURE","status":"FAILED","details":{"failed_attempts":4}}]';
  assert public.admin_get_audit_history(category_param=>'AUTH',actor_param=>owner_id,attention_only_param=>true)->>'total'='0';
  attempt := public.admin_get_audit_history(claim_id::text,'PIN_REQUESTS');
  assert attempt#>'{rows,0,pin,activity}' @> '[{"action":"AUTH_TEMP_PIN_SUCCEEDED"},{"action":"PIN_CHANGED"}]';
end;
$$;

rollback;
