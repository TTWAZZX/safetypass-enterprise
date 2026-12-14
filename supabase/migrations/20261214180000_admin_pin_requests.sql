begin;

create table public.pin_reset_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  contact_email text,
  state text not null default 'WAITING'
    check (state in ('WAITING','PROCESSING','APPROVED','REJECTED','CLOSED')),
  requested_at timestamptz not null default now(),
  reviewed_by uuid references public.users(id) on delete set null,
  reviewed_at timestamptz,
  expires_at timestamptz,
  mail_attempt_at timestamptz,
  mailed_at timestamptz
);
alter table public.pin_reset_requests enable row level security;
revoke all on public.pin_reset_requests from public, anon, authenticated;
create unique index pin_request_one_open on public.pin_reset_requests(user_id)
  where state in ('WAITING','PROCESSING');
create index pin_request_recent on public.pin_reset_requests(user_id, requested_at desc);

-- Only the backend receives the configured recipients. The anonymous caller
-- sees the same acknowledgement for unknown, duplicate and eligible IDs.
create function public.service_request_pin_reset(national_id_param text, email_param text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  target_id uuid;
  request_id uuid;
begin
  if email_param is null or length(email_param) > 254
     or email_param !~ '^[A-Za-z0-9_.+-]+@[A-Za-z0-9.-]+[.][A-Za-z]{2,}$' then
    raise exception 'Invalid contact address';
  end if;
  select u.id into target_id
  from public.users u join auth.users a on a.id = u.id
  join public.user_auth_security s on s.user_id = u.id
  where national_id_param ~ '^[0-9]{13}$'
    and u.national_id_fingerprint = encode(extensions.digest(national_id_param, 'sha256'), 'hex')
    and a.email = national_id_param || '@safetypass.com'
    and u.is_active and u.pdpa_agreed and u.role = 'USER'
    and (s.pin_reset_state = 'NONE' or s.pin_reset_expires_at <= now())
  for update of u;
  if not found then return null; end if;

  update public.pin_reset_requests set state = 'CLOSED', contact_email = null
  where user_id = target_id and state in ('WAITING','PROCESSING') and requested_at <= now() - interval '24 hours';
  if exists (select 1 from public.pin_reset_requests where user_id = target_id
             and (state in ('WAITING','PROCESSING') or requested_at > now() - interval '5 minutes')) then
    return null;
  end if;
  insert into public.pin_reset_requests(user_id, contact_email)
  values(target_id, email_param) returning id into request_id;
  return jsonb_build_object('id',request_id,'recipients',(
    select coalesce(jsonb_agg(distinct lower(trim(r.email))), '[]'::jsonb)
    from public.external_registration_notification_recipients r
    where r.is_active and r.purpose = 'EXTERNAL_REGISTRATION_ADMIN'
  ));
end;
$$;

create function public.service_list_pin_requests(actor_id_param uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform public.service_assert_admin_identity_actor(actor_id_param);
  update public.pin_reset_requests set state = 'CLOSED', contact_email = null
    where contact_email is not null and
      ((state in ('WAITING','PROCESSING') and requested_at <= now() - interval '24 hours')
        or (state = 'APPROVED' and expires_at <= now()));
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',r.id,'name',u.name,'vendor',v.name,'maskedId',public.mask_national_id(split_part(a.email,'@',1)),
      'email',r.contact_email,'requestedAt',r.requested_at,'state',r.state,'expiresAt',r.expires_at,
      'busy',coalesce((r.state = 'PROCESSING' and r.reviewed_at > now() - interval '2 minutes') or
                      (r.state = 'APPROVED' and r.mail_attempt_at > now() - interval '30 seconds'),false)
    ) order by r.requested_at), '[]'::jsonb)
    from public.pin_reset_requests r join public.users u on u.id = r.user_id
    join auth.users a on a.id = r.user_id left join public.vendors v on v.id = u.vendor_id
    where r.contact_email is not null and r.state in ('WAITING','PROCESSING','APPROVED')
  );
end;
$$;

-- Serialize the decision and start the existing administrator reset in the
-- same transaction. The request ID is a reference, never an authorization.
create function public.service_review_pin_request(actor_id_param uuid, request_id_param uuid, approve_param boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  target_id uuid;
  auth_email text;
  decision text := case when approve_param then 'PROCESSING' else 'REJECTED' end;
begin
  perform public.service_assert_admin_identity_actor(actor_id_param);
  select u.id, a.email into target_id, auth_email
    from public.users u join public.pin_reset_requests r on r.user_id = u.id
    join auth.users a on a.id = u.id
    where r.id = request_id_param and u.id <> actor_id_param
      and (not approve_param or (u.role = 'USER' and u.is_active and u.pdpa_agreed))
    for update of u;
  if not found or approve_param is null then return null; end if;

  update public.pin_reset_requests
  set state = decision, reviewed_by = actor_id_param, reviewed_at = now(),
      contact_email = case when approve_param then contact_email end
  where id = request_id_param and user_id = target_id
    and requested_at > now() - interval '24 hours'
    and (state = 'WAITING' or (approve_param and state = 'PROCESSING' and reviewed_at <= now() - interval '2 minutes'));
  if not found then return null; end if;
  if approve_param then
    perform public.service_begin_admin_pin_reset(actor_id_param,target_id);
  end if;
  insert into public.audit_logs(actor_user_id,admin_email,action,target,details)
  values(actor_id_param,coalesce(public.admin_audit_actor_label(actor_id_param),'unknown'),
    case when approve_param then 'PIN_REQUEST_ACCEPTED' else 'PIN_REQUEST_REJECTED' end,
    'users:' || target_id::text,jsonb_build_object('request_id',request_id_param)::text);
  return jsonb_build_object('state',decision,'user_id',target_id,
    'identity',case when approve_param then split_part(auth_email,'@',1) end);
end;
$$;

-- Activate notification only once Auth has changed. Also handles the
-- existing recovery path after an interrupted admin reset.
create function public.sync_pin_request_state() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.pin_reset_state = 'ACTIVE' and old.pin_reset_state = 'PENDING' then
    update public.pin_reset_requests set state = 'APPROVED', expires_at = new.pin_reset_expires_at
      where user_id = new.user_id and state = 'PROCESSING' and reviewed_by = new.pin_reset_by;
    update public.pin_reset_requests set state = 'CLOSED',contact_email = null
      where user_id = new.user_id and (state in ('WAITING','PROCESSING')
        or (state = 'APPROVED' and expires_at is distinct from new.pin_reset_expires_at));
  elsif new.pin_reset_state = 'NONE' and (old.pin_reset_state <> 'NONE' or old.pin_changed_at is distinct from new.pin_changed_at) then
    update public.pin_reset_requests set state = 'CLOSED', contact_email = null
      where user_id = new.user_id and contact_email is not null;
  end if;
  return new;
end;
$$;
create trigger sync_pin_request_state after update of pin_reset_state,pin_changed_at
  on public.user_auth_security for each row execute function public.sync_pin_request_state();

create function public.service_pin_result_mail(actor_id_param uuid, request_id_param uuid, delivered_param boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare item public.pin_reset_requests%rowtype;
begin
  perform public.service_assert_admin_identity_actor(actor_id_param);
  if delivered_param then
    update public.pin_reset_requests set mailed_at = now(), contact_email = null
      where id = request_id_param and state = 'APPROVED' and mail_attempt_at is not null and mailed_at is null;
    return jsonb_build_object('sent',found);
  end if;
  update public.pin_reset_requests r set mail_attempt_at = now()
  from public.user_auth_security s join public.users u on u.id = s.user_id
  where r.id = request_id_param and r.user_id = s.user_id and u.is_active and u.role = 'USER'
    and r.state = 'APPROVED' and r.contact_email is not null and r.mailed_at is null
    and (r.mail_attempt_at is null or r.mail_attempt_at <= now() - interval '30 seconds')
    and r.expires_at > now() and r.expires_at = s.pin_reset_expires_at and s.pin_reset_state = 'ACTIVE'
  returning r.* into item;
  if not found then return null; end if;
  return jsonb_build_object('email',item.contact_email,'expires_at',item.expires_at);
end;
$$;

revoke all on function public.sync_pin_request_state(), public.service_request_pin_reset(text,text),
  public.service_list_pin_requests(uuid), public.service_review_pin_request(uuid,uuid,boolean),
  public.service_pin_result_mail(uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function public.service_request_pin_reset(text,text), public.service_list_pin_requests(uuid),
  public.service_review_pin_request(uuid,uuid,boolean), public.service_pin_result_mail(uuid,uuid,boolean) to service_role;

-- Retire device enrollment and anonymous device-triggered resets, while
-- allowing a previously issued temporary PIN to finish its 30-minute window.
revoke execute on function public.service_set_pin_recovery_device(uuid,text,text),
  public.service_begin_device_pin_reset(text,text) from service_role;
commit;
