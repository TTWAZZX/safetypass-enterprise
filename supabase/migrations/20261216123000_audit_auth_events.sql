begin;

-- Only counted failures update last_failed_at to a non-null value. Other
-- operations clear the counter and must not create a failed login event.
create function public.audit_auth_event()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  subject text := 'users:' || new.user_id::text;
  info jsonb := jsonb_build_object('failed_attempts',new.failed_attempts);
begin
  -- We can identify the affected account, but not who attempted to sign in.
  perform public.write_activity_audit(null,'AUTH_LOGIN_FAILED',subject,info);
  if new.locked_until > now() and new.locked_until is distinct from old.locked_until then
    perform public.write_activity_audit(null,'AUTH_ACCOUNT_LOCKED',subject,
      info || jsonb_build_object('locked_until',new.locked_until));
  end if;
  return null;
exception when others then
  raise warning 'Authentication failure audit unavailable';
  return null;
end;
$$;
revoke all on function public.audit_auth_event() from public, anon, authenticated, service_role;

create trigger audit_auth_event after update of last_failed_at on public.user_auth_security
  for each row when (new.failed_attempts > 0 and new.last_failed_at is not null
    and (new.last_failed_at is distinct from old.last_failed_at or new.failed_attempts is distinct from old.failed_attempts))
  execute function public.audit_auth_event();

-- Log the current state before the service RPC clears the reset fields. The
-- next UPDATE takes the same row lock. A failed RPC rolls back its audit too.
create function public.audit_auth_activity(account_id uuid, is_login boolean)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  previous record;
  code text;
  request_id uuid;
begin
  select s.pin_reset_state, s.pin_setup_required, s.pin_version, s.pin_reset_by, s.pin_reset_expires_at
    into previous from public.user_auth_security s where s.user_id=account_id for update;
  if not found then return; end if;
  if is_login then
    code := case when previous.pin_reset_state = 'ACTIVE' then 'AUTH_TEMP_PIN_SUCCEEDED'
                 else 'AUTH_LOGIN_SUCCEEDED' end;
  else
    code := case when previous.pin_reset_state = 'NONE' and (previous.pin_setup_required or previous.pin_version < 2)
                   then 'PIN_SETUP_COMPLETED'
                 else 'PIN_CHANGED' end;
  end if;
  if previous.pin_reset_state = 'ACTIVE' then
    select r.id into request_id from public.pin_reset_requests r
    where r.user_id = account_id and r.state = 'APPROVED'
      and r.reviewed_by = previous.pin_reset_by and r.expires_at = previous.pin_reset_expires_at
    order by r.reviewed_at desc limit 1;
  end if;
  perform public.write_activity_audit(account_id,code,'users:'||account_id::text,
    jsonb_build_object('request_id',request_id));
exception when others then
  raise warning 'Authentication audit unavailable';
end;
$$;
revoke all on function public.audit_auth_activity(uuid,boolean) from public, anon, authenticated, service_role;

-- Keep the service-only signatures, grants and original state transitions
-- from 20261123091000. These two calls distinguish a login from a PIN change
-- without requiring custom PostgreSQL configuration parameters.
create or replace function public.complete_auth_pin_change(user_id_param uuid, national_id_param text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if national_id_param is null or national_id_param !~ '^[0-9]{13}$' then
    raise exception 'Invalid identity';
  end if;
  update public.users
  set last_login = now()
  where id = user_id_param and is_active is true and pdpa_agreed is true
    and national_id_fingerprint = encode(extensions.digest(national_id_param, 'sha256'), 'hex');
  if not found then raise exception 'Identity mismatch'; end if;

  perform public.audit_auth_activity(user_id_param, false);
  update public.user_auth_security
  set failed_attempts = 0, last_failed_at = null, locked_until = null,
      pin_version = 2, pin_changed_at = now(), pin_setup_required = false,
      pin_reset_state = 'NONE', pin_reset_requested_at = null,
      pin_reset_expires_at = null, pin_reset_by = null, updated_at = now()
  where user_id = user_id_param;
  if not found then raise exception 'Authentication security state not found'; end if;
end;
$$;

create or replace function public.record_auth_login_success(national_id_param text, pin_version_param integer default 1)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_id uuid;
begin
  select u.id into target_id
  from public.users u
  where national_id_param ~ '^[0-9]{13}$'
    and u.national_id_fingerprint = encode(extensions.digest(national_id_param, 'sha256'), 'hex')
  order by exists (select 1 from auth.users au where au.id = u.id) desc,
    coalesce(u.pdpa_agreed, false) desc, u.created_at desc
  limit 1;

  -- A successful submission of a temporary PIN does not finish PIN setup.
  update public.users set last_login = now()
  where id = target_id and pdpa_agreed is true and is_active is true
    and exists (
      select 1 from public.user_auth_security s where s.user_id = target_id
        and s.pin_reset_state = 'NONE' and not s.pin_setup_required
    );

  perform public.audit_auth_activity(target_id, true);
  update public.user_auth_security s
  set failed_attempts = 0, last_failed_at = null, locked_until = null,
      pin_version = greatest(s.pin_version, case when pin_version_param = 2 then 2 else 1 end),
      pin_changed_at = case when pin_version_param = 2 and s.pin_version < 2 then now() else s.pin_changed_at end,
      updated_at = now()
  where s.user_id = target_id;
end;
$$;

-- Expiry is recorded only when the existing cleanup closes a request.
-- No extra job, writes to the request, or duplicate approval/rejection.
create function public.audit_pin_request_closure()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform public.write_activity_audit(null,
    case when old.requested_at <= now() - interval '24 hours'
      then 'PIN_REQUEST_EXPIRED' else 'PIN_REQUEST_CLOSED' end,
    'users:' || old.user_id::text, jsonb_build_object('request_id', old.id));
  return null;
exception when others then
  raise warning 'PIN request closure audit unavailable';
  return null;
end;
$$;

revoke all on function public.audit_pin_request_closure() from public, anon, authenticated, service_role;

create trigger audit_pin_request_closure
  after update of state on public.pin_reset_requests
  for each row when (old.state in ('WAITING', 'PROCESSING') and new.state = 'CLOSED')
  execute function public.audit_pin_request_closure();

commit;
