begin;

-- A single opt-in browser per account. Only the service role sees the digest.
alter table public.user_auth_security
  add column recovery_device_hash text,
  add column recovery_device_expires_at timestamptz;

create function public.clear_pin_recovery_device() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.pin_changed_at is distinct from old.pin_changed_at
     or (new.pin_reset_state <> 'NONE' and
         (new.pin_reset_state = 'ACTIVE' or new.pin_reset_by is distinct from new.user_id)) then
    new.recovery_device_hash := null;
    new.recovery_device_expires_at := null;
  end if;
  return new;
end;
$$;
revoke all on function public.clear_pin_recovery_device() from public, anon, authenticated;
create trigger clear_pin_recovery_device before update of pin_changed_at, pin_reset_state
on public.user_auth_security for each row execute function public.clear_pin_recovery_device();

-- Enrollment is called only after a successful, permanent PIN login.
-- Passing null revokes the current device from any authenticated session.
create function public.service_set_pin_recovery_device(
  user_id_param uuid, national_id_param text, device_hash_param text
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.user_auth_security s
  set recovery_device_hash = device_hash_param,
      recovery_device_expires_at = case when device_hash_param is not null then now() + interval '180 days' end
  from public.users u join auth.users a on a.id = u.id
  where u.id = user_id_param and u.id = s.user_id and u.role = 'USER'
    and u.is_active and u.pdpa_agreed and s.pin_reset_state = 'NONE'
    and not s.pin_setup_required and s.pin_version = 2
    and national_id_param ~ '^[0-9]{13}$'
    and a.email = national_id_param || '@safetypass.com'
    and u.national_id_fingerprint = encode(extensions.digest(national_id_param, 'sha256'), 'hex')
    and (device_hash_param is null or device_hash_param ~ '^[0-9a-f]{64}$');
  return found;
end;
$$;

-- A conditional update serializes simultaneous attempts. Retry an interrupted
-- Auth update only from the same device, keeping the original deadline.
create function public.service_begin_device_pin_reset(
  national_id_param text, device_hash_param text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  target_id uuid;
begin
  update public.user_auth_security s
  set pin_reset_state = 'PENDING', pin_reset_by = s.user_id,
      pin_reset_requested_at = now(), updated_at = now(),
      pin_reset_expires_at = case when s.pin_reset_state = 'NONE' then now() + interval '30 minutes'
                                  else s.pin_reset_expires_at end
  from public.users u join auth.users a on a.id = u.id
  where u.id = s.user_id and u.role = 'USER' and u.is_active and u.pdpa_agreed
    and s.pin_version = 2 and not s.pin_setup_required
    and national_id_param ~ '^[0-9]{13}$'
    and a.email = national_id_param || '@safetypass.com'
    and u.national_id_fingerprint = encode(extensions.digest(national_id_param, 'sha256'), 'hex')
    and s.recovery_device_hash = device_hash_param and s.recovery_device_expires_at > now()
    and (s.pin_reset_state = 'NONE' or
      (s.pin_reset_state = 'PENDING' and s.pin_reset_by = s.user_id
       and s.pin_reset_requested_at < now() - interval '30 seconds' and s.pin_reset_expires_at > now()))
  returning s.user_id into target_id;
  return target_id;
end;
$$;

create function public.service_finish_device_pin_reset(
  user_id_param uuid, device_hash_param text, cancel_param boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  deadline timestamptz;
begin
  if cancel_param then
    -- Roll back only a definitive rejection, never a lost Auth response.
    update public.user_auth_security s
    set pin_reset_state = 'NONE', pin_reset_by = null, pin_reset_requested_at = null,
        pin_reset_expires_at = null, updated_at = now()
    where s.user_id = user_id_param and s.pin_reset_by = s.user_id and s.pin_reset_state = 'PENDING'
      and s.recovery_device_hash = device_hash_param
      and not exists (select 1 from auth.users a where a.id = s.user_id
                      and a.raw_user_meta_data->>'password_scheme' = 'pin-v2-device-reset');
    return null;
  end if;

  update public.user_auth_security s
  set pin_reset_state = 'ACTIVE', failed_attempts = 0, last_failed_at = null,
      locked_until = null, updated_at = now()
  from public.users u join auth.users a on a.id = u.id
  where s.user_id = user_id_param and s.pin_reset_by = s.user_id and s.user_id = u.id
    and s.pin_reset_state = 'PENDING' and s.pin_reset_expires_at > now()
    and s.recovery_device_hash = device_hash_param
    and u.role = 'USER' and u.is_active and u.pdpa_agreed
    and a.raw_user_meta_data->>'password_scheme' = 'pin-v2-device-reset'
    and a.email ~ '^[0-9]{13}@safetypass[.]com$'
    and u.national_id_fingerprint = encode(extensions.digest(split_part(a.email, '@', 1), 'sha256'), 'hex')
  returning s.pin_reset_expires_at into deadline;
  if not found then return null; end if;

  insert into public.audit_logs(actor_user_id, admin_email, action, target, details)
  values (user_id_param, 'self-service', 'USER_PIN_RESET', 'users:' || user_id_param::text,
          jsonb_build_object('expires_at', deadline, 'pin_value_recorded', false)::text);
  return jsonb_build_object('reset_state', 'ACTIVE', 'expires_at', deadline);
end;
$$;

revoke all on function public.service_set_pin_recovery_device(uuid,text,text),
  public.service_begin_device_pin_reset(text,text),
  public.service_finish_device_pin_reset(uuid,text,boolean) from public, anon, authenticated;
grant execute on function public.service_set_pin_recovery_device(uuid,text,text),
  public.service_begin_device_pin_reset(text,text),
  public.service_finish_device_pin_reset(uuid,text,boolean) to service_role;

-- Distinguish self-service temporary credentials from administrator resets.
create or replace function public.get_auth_login_context(national_id_param text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user_exists', true,
    'user_id', u.id,
    'is_active', coalesce(u.is_active, false),
    'pin_version', coalesce(s.pin_version, 1),
    'locked_until', s.locked_until,
    'pin_reset_state', coalesce(s.pin_reset_state, 'NONE'),
    'pin_reset_expires_at', s.pin_reset_expires_at,
    'device_pin_reset', coalesce(s.pin_reset_by = u.id, false),
    'pin_setup_required', coalesce(s.pin_setup_required, false),
    'registration_invitation_required', public.registration_invitation_required()
  )
  from public.users u
  left join public.user_auth_security s on s.user_id = u.id
  where national_id_param ~ '^[0-9]{13}$'
    and u.national_id_fingerprint = encode(extensions.digest(national_id_param, 'sha256'), 'hex')
  order by exists (select 1 from auth.users au where au.id = u.id) desc,
           coalesce(u.pdpa_agreed, false) desc,
           u.created_at desc
  limit 1
$$;
revoke all on function public.get_auth_login_context(text) from public, anon, authenticated;
grant execute on function public.get_auth_login_context(text) to service_role;

commit;
