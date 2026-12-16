begin;

-- Both a successful login and a PIN change can clear counters and set
-- pin_changed_at. Tag the existing service-only RPCs so unrelated security
-- updates cannot be mistaken for logins. PostgreSQL restores the setting
-- on function exit. Authorization is still enforced by the RPC/table grants.
alter function public.record_auth_login_failure(text)
  set safetypass.auth_event to 'failure';
alter function public.record_auth_login_success(text, integer)
  set safetypass.auth_event to 'login';
alter function public.complete_auth_pin_change(uuid, text)
  set safetypass.auth_event to 'change';

create function public.audit_auth_event()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  source_event text := current_setting('safetypass.auth_event', true);
  subject text := 'users:' || new.user_id::text;
  code text;
  request_id uuid;
  info jsonb := '{}'::jsonb;
begin
  if source_event = 'failure' and new.failed_attempts > 0 and new.last_failed_at is not null then
    -- We can identify the affected account, but not who attempted to sign in.
    info := jsonb_build_object('failed_attempts', new.failed_attempts);
    perform public.write_activity_audit(null, 'AUTH_LOGIN_FAILED', subject, info);
    if new.locked_until > now() and new.locked_until is distinct from old.locked_until then
      perform public.write_activity_audit(null, 'AUTH_ACCOUNT_LOCKED', subject,
        info || jsonb_build_object('locked_until', new.locked_until));
    end if;
    return null;
  end if;

  if source_event = 'login' then
    code := case when old.pin_reset_state = 'ACTIVE' then 'AUTH_TEMP_PIN_SUCCEEDED'
                 else 'AUTH_LOGIN_SUCCEEDED' end;
  elsif source_event = 'change' then
    code := case when old.pin_reset_state = 'NONE' and (old.pin_setup_required or old.pin_version < 2)
                   then 'PIN_SETUP_COMPLETED'
                 else 'PIN_CHANGED' end;
  else
    return null;
  end if;

  -- A manual reset may have no associated request. Link only the approval
  -- for this account, reviewer and exact reset deadline.
  if old.pin_reset_state = 'ACTIVE' then
    select r.id into request_id from public.pin_reset_requests r
    where r.user_id = new.user_id and r.state = 'APPROVED'
      and r.reviewed_by = old.pin_reset_by and r.expires_at = old.pin_reset_expires_at
    order by r.reviewed_at desc limit 1;
    if request_id is not null then
      info := jsonb_build_object('request_id', request_id);
    end if;
  end if;
  perform public.write_activity_audit(new.user_id, code, subject, info);
  return null;
exception when others then
  raise warning 'Authentication audit unavailable';
  return null;
end;
$$;

revoke all on function public.audit_auth_event() from public, anon, authenticated, service_role;

-- This AFTER trigger runs before sync_pin_request_state so it can link the
-- request even when the PIN change closes a pending notification.
create trigger audit_auth_event
  after update of last_failed_at, pin_changed_at on public.user_auth_security
  for each row execute function public.audit_auth_event();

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
