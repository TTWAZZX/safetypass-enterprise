-- Run with synthetic data in an isolated test database.
begin;
do $$
declare
  uid constant uuid := 'ac000000-0000-4000-8000-111111111111';
  nid constant text := '1888888888829';
  device constant text := repeat('b', 64);
  result jsonb;
  rpc text;
begin
  foreach rpc in array array['service_set_pin_recovery_device(uuid,text,text)',
    'service_begin_device_pin_reset(text,text)', 'service_finish_device_pin_reset(uuid,text,boolean)']
  loop
    assert not has_function_privilege('anon', rpc, 'EXECUTE');
    assert not has_function_privilege('authenticated', rpc, 'EXECUTE');
    -- Only completion of a previously issued temporary PIN remains available.
    assert has_function_privilege('service_role', rpc, 'EXECUTE') = (rpc like 'service_finish%');
  end loop;
  insert into auth.users(id,email,raw_user_meta_data) values(uid,nid || '@safetypass.com','{}');
  insert into public.users(id,national_id,name,role,pdpa_agreed,is_active,national_id_hash,national_id_fingerprint)
  values(uid,nid,'Recovery test','USER',true,true,encode(extensions.digest(nid,'sha256'),'hex'),
         encode(extensions.digest(nid,'sha256'),'hex'));

  assert not public.service_set_pin_recovery_device(uid,nid,device);
  update public.user_auth_security set pin_version = 2 where user_id = uid;
  assert public.service_begin_device_pin_reset(nid,device) is null;
  assert public.service_set_pin_recovery_device(uid,nid,device);
  assert public.service_set_pin_recovery_device(uid,nid,null);
  assert public.service_begin_device_pin_reset(nid,device) is null;
  assert public.service_set_pin_recovery_device(uid,nid,device);
  assert public.service_begin_device_pin_reset(nid,repeat('a',64)) is null;
  assert public.service_begin_device_pin_reset('1888888888828',device) is null;

  update public.users set is_active = false where id = uid;
  assert public.service_begin_device_pin_reset(nid,device) is null;
  update public.users set is_active = true, role = 'ADMIN' where id = uid;
  assert public.service_begin_device_pin_reset(nid,device) is null;
  assert not public.service_set_pin_recovery_device(uid,nid,device);
  update public.users set role = 'USER' where id = uid;
  update public.user_auth_security set recovery_device_expires_at = now() where user_id = uid;
  assert public.service_begin_device_pin_reset(nid,device) is null;

  assert public.service_set_pin_recovery_device(uid,nid,device);
  assert public.service_begin_device_pin_reset(nid,device) = uid;
  assert public.service_finish_device_pin_reset(uid,device,false) is null;
  perform public.service_finish_device_pin_reset(uid,device,true);
  assert (public.get_auth_login_context(nid)->>'pin_reset_state') = 'NONE';
  assert public.service_begin_device_pin_reset(nid,device) = uid;
  assert public.service_begin_device_pin_reset(nid,device) is null;
  assert not public.service_set_pin_recovery_device(uid,nid,device);
  update auth.users set raw_user_meta_data = '{"password_scheme":"pin-v2-device-reset"}' where id = uid;
  assert public.service_finish_device_pin_reset(uid,repeat('f',64),false) is null;
  result := public.service_finish_device_pin_reset(uid,device,false);
  assert result->>'reset_state' = 'ACTIVE';
  assert (result->>'expires_at')::timestamptz = now() + interval '30 minutes';
  assert (public.get_auth_login_context(nid)->>'device_pin_reset')::boolean;
  assert public.service_begin_device_pin_reset(nid,device) is null;
  assert public.service_finish_device_pin_reset(uid,device,false) is null;
  assert (select recovery_device_hash is null from public.user_auth_security where user_id = uid);
  assert (select count(*) from public.audit_logs where actor_user_id = uid and action = 'USER_PIN_RESET') = 1;
  perform public.complete_auth_pin_change(uid,nid);
  assert (public.get_auth_login_context(nid)->>'pin_reset_state') = 'NONE';
  assert public.service_begin_device_pin_reset(nid,device) is null;
  assert public.service_set_pin_recovery_device(uid,nid,device);
  update public.user_auth_security set pin_reset_state = 'PENDING', pin_reset_by = null where user_id = uid;
  assert (select recovery_device_hash is null from public.user_auth_security where user_id = uid);
  assert not (public.get_auth_login_context(nid)->>'device_pin_reset')::boolean;
end;
$$;
rollback;
