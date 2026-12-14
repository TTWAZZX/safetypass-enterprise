begin;
do $$
declare
  actor constant uuid := 'ace00000-0000-4000-8000-000000000001';
  target constant uuid := 'ace00000-0000-4000-8000-000000000002';
  nid constant text := '1888888888899';
  mail constant text := 'requester@example.org';
  request_id uuid;
  result jsonb;
  rpc text;
begin
  foreach rpc in array array['service_request_pin_reset(text,text)','service_list_pin_requests(uuid)',
    'service_review_pin_request(uuid,uuid,boolean)','service_pin_result_mail(uuid,uuid,boolean)']
  loop
    assert not has_function_privilege('anon',rpc,'EXECUTE');
    assert not has_function_privilege('authenticated',rpc,'EXECUTE');
    assert has_function_privilege('service_role',rpc,'EXECUTE');
  end loop;
  assert not has_table_privilege('authenticated','public.pin_reset_requests','SELECT');
  insert into auth.users(id,email,raw_user_meta_data) values
    (target,nid || '@safetypass.com','{}'),(actor,'1888888888898@safetypass.com','{}');
  insert into public.users(id,national_id,name,role,pdpa_agreed,is_active,national_id_hash,national_id_fingerprint)
  select id,split_part(email,'@',1),'Request test',case when id=actor then 'ADMIN' else 'USER' end,
         true,true,encode(extensions.digest(split_part(email,'@',1),'sha256'),'hex'),
         encode(extensions.digest(split_part(email,'@',1),'sha256'),'hex')
    from auth.users where id in (actor,target);
  insert into public.external_registration_notification_recipients(display_name,email,purpose,is_active,created_by)
    values('Active','staff@example.org','EXTERNAL_REGISTRATION_ADMIN',true,actor),
          ('Inactive','disabled@example.org','EXTERNAL_REGISTRATION_ADMIN',false,actor);

  assert public.service_request_pin_reset('1888888888898',mail) is null;
  assert public.service_request_pin_reset('1888888888897',mail) is null;
  result := public.service_request_pin_reset(nid,mail);
  assert result->'recipients' ? 'staff@example.org';
  assert not (result->'recipients' ? 'disabled@example.org');
  request_id := (result->>'id')::uuid;
  assert public.service_request_pin_reset(nid,'other@example.org') is null;
  assert public.get_auth_login_context(nid)->>'pin_reset_state' = 'NONE';
  assert public.service_list_pin_requests(actor)->0->>'email' = mail;
  assert public.service_list_pin_requests(actor)->0->>'maskedId' <> nid;
  begin
    perform public.service_review_pin_request(target,request_id,true);
    raise exception 'Non-admin accepted';
  exception when others then
    if sqlerrm <> 'Active admin required' then raise; end if;
  end;
  assert public.service_review_pin_request(actor,request_id,false)->>'state' = 'REJECTED';
  assert public.service_review_pin_request(actor,request_id,true) is null;
  assert public.get_auth_login_context(nid)->>'pin_reset_state' = 'NONE';
  update public.pin_reset_requests set requested_at = now() - interval '10 minutes' where id=request_id;
  request_id := (public.service_request_pin_reset(nid,mail)->>'id')::uuid;
  update public.pin_reset_requests set requested_at = now() - interval '25 hours' where id=request_id;
  assert public.service_review_pin_request(actor,request_id,true) is null;
  request_id := (public.service_request_pin_reset(nid,mail)->>'id')::uuid;
  assert public.service_review_pin_request(actor,request_id,true)->>'state' = 'PROCESSING';
  assert public.service_review_pin_request(actor,request_id,true) is null;
  assert public.service_review_pin_request(actor,request_id,false) is null;
  assert public.service_pin_result_mail(actor,request_id,false) is null;
  assert public.get_auth_login_context(nid)->>'pin_reset_state' = 'PENDING';
  perform public.service_activate_admin_pin_reset(actor,target);
  assert not (public.get_auth_login_context(nid)->>'device_pin_reset')::boolean;
  result := public.service_pin_result_mail(actor,request_id,false);
  assert result->>'email' = mail;
  assert (result->>'expires_at')::timestamptz = now() + interval '30 minutes';
  assert public.service_pin_result_mail(actor,request_id,false) is null;
  update public.pin_reset_requests set mail_attempt_at = now() - interval '31 seconds' where id=request_id;
  assert public.service_pin_result_mail(actor,request_id,false)->>'email' = mail;
  assert (public.service_pin_result_mail(actor,request_id,true)->>'sent')::boolean;
  assert public.service_pin_result_mail(actor,request_id,false) is null;
  assert public.service_list_pin_requests(actor) = '[]'::jsonb;
  assert not exists(select 1 from public.pin_reset_requests where contact_email is not null and user_id=target);
end;
$$;
rollback;
