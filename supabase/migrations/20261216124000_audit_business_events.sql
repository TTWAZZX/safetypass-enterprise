begin;

-- Observe completed writes only. Never serialize a source row, question snapshot,
-- permit number, verification token, contact detail or configuration value.
create function public.audit_business_activity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  actor_id uuid;
  action_code text;
  target_key text;
  metadata jsonb := '{}'::jsonb;
  changed_fields text[];
  exam_kind text;
  question_id uuid;
begin
  actor_id := auth.uid();

  case tg_table_name
    when 'users' then
      -- Admin edits have their own audit trigger. Registration either inserts a
      -- new account or completes a staged account with consent in this transaction.
      if new.id is distinct from actor_id or new.role is distinct from 'USER'
         or new.pdpa_agreed is not true then return null; end if;
      target_key := 'users:' || new.id::text;
      if tg_op = 'INSERT' or old.pdpa_agreed is not true then
        -- Identity repairs copy an earlier consent timestamp.
        if new.pdpa_agreed_at is distinct from now() then return null; end if;
        action_code := 'USER_REGISTRATION_COMPLETED';
      else
        changed_fields := array_remove(array[
          case when new.name is distinct from old.name then 'name' end,
          case when new.age is distinct from old.age then 'age' end,
          case when new.date_of_birth is distinct from old.date_of_birth then 'date_of_birth' end,
          case when new.nationality is distinct from old.nationality then 'nationality' end,
          case when new.vendor_id is distinct from old.vendor_id then 'vendor_id' end,
          case when new.avatar_url is distinct from old.avatar_url then 'avatar_url' end
        ], null);
        if cardinality(changed_fields) = 0 then return null; end if;
        action_code := 'USER_PROFILE_UPDATED';
        metadata := jsonb_build_object('changed_fields', changed_fields);
      end if;

    when 'exam_history' then
      -- submit_safety_exam writes both exam_history and exam_logs for one attempt.
      if new.user_id is null then return null; end if;
      action_code := case new.status
        when 'PASSED' then 'EXAM_PASSED'
        when 'FAILED' then 'EXAM_FAILED' end;
      target_key := 'users:' || new.user_id::text;
      exam_kind := new.exam_type;
      metadata := jsonb_build_object('score', new.score, 'total_questions', new.total_questions);

    when 'question_revisions' then
      -- Revisions distinguish an edit from publication and restoration.
      action_code := case new.change_type
        when 'CREATE' then 'QUESTION_CREATED'
        when 'SAVE' then 'QUESTION_SAVED'
        when 'PUBLISH' then 'QUESTION_PUBLISHED'
        when 'UNPUBLISH' then 'QUESTION_UNPUBLISHED'
        when 'RESTORE' then 'QUESTION_RESTORED' end;
      question_id := new.question_id;
      exam_kind := new.snapshot->>'type';
      metadata := jsonb_build_object('revision_no', new.revision_no);

    when 'questions' then
      -- Deletion removes the revisions, so record it on the question itself.
      action_code := 'QUESTION_DELETED';
      question_id := old.id;
      exam_kind := old.type;

    when 'work_permits' then
      if tg_op = 'UPDATE' and new.status is not distinct from old.status then return null; end if;
      target_key := 'users:' || new.user_id::text;
      action_code := case new.status
        when 'ACTIVE' then 'WORK_PERMIT_ISSUED'
        when 'EXPIRED' then 'WORK_PERMIT_EXPIRED'
        when 'REVOKED' then 'WORK_PERMIT_REVOKED' end;
      if new.status = 'ACTIVE' then
        metadata := jsonb_build_object('expires_at', new.expire_date);
      end if;

    when 'supplier_outsource_passes' then
      if tg_op = 'UPDATE' and new.status is not distinct from old.status then return null; end if;
      target_key := 'users:' || new.user_id::text;
      if new.status = 'ACTIVE' then
        action_code := 'SUPPLIER_PASS_ISSUED';
        metadata := jsonb_build_object('expires_at', new.expires_at);
      elsif new.status = 'REVOKED' then
        -- trg_audit_admin_supplier_pass_mutation already records administrator revocations.
        if tg_op = 'UPDATE' and actor_id is not null and public.is_admin() then return null; end if;
        action_code := 'SUPPLIER_PASS_REVOKED';
      end if;

    when 'system_config' then
      -- External registration and User 360 toggles already write their own audits.
      if tg_op = 'UPDATE' and new.value is not distinct from old.value then return null; end if;
      if new.key not in (
        'PASSING_SCORE_INDUCTION', 'PASSING_SCORE_WORK_PERMIT', 'PASSING_SCORE_SUPPLIER_OUTSOURCE',
        'SUPPLIER_OUTSOURCE_VALIDITY_DAYS', 'SUPPLIER_OUTSOURCE_ENABLED',
        'REGISTRATION_INVITATION_REQUIRED', 'manual_url', 'support_url'
      ) then return null; end if;
      action_code := 'SYSTEM_SETTING_CHANGED';
      target_key := 'system_config';
      metadata := jsonb_build_object('setting_key', new.key);
      if new.key in ('SUPPLIER_OUTSOURCE_ENABLED', 'REGISTRATION_INVITATION_REQUIRED')
         and new.value in ('true', 'false') then
        metadata := metadata || jsonb_build_object('enabled', new.value = 'true');
      end if;

    when 'external_access_applications' then
      if new.status <> 'SUBMITTED' or new.request_no !~ '^EXT-[0-9]{4}-[0-9]{6}$' then return null; end if;
      -- The public application flow has no verified account identity.
      actor_id := null;
      target_key := new.request_no;
      if tg_op = 'INSERT' then
        action_code := 'EXTERNAL_REGISTRATION_APPLICATION_SUBMITTED';
      elsif old.status in ('REJECTED', 'NEED_MORE_INFO') then
        action_code := 'EXTERNAL_REGISTRATION_APPLICATION_RESUBMITTED';
      end if;
  end case;

  if action_code is null then return null; end if;
  if question_id is not null then
    target_key := 'questions';
    metadata := metadata || jsonb_build_object('question_code', 'Q-' || upper(right(question_id::text, 6)));
  end if;
  if exam_kind in ('INDUCTION', 'WORK_PERMIT', 'SUPPLIER_OUTSOURCE') then
    metadata := metadata || jsonb_build_object('exam_type', exam_kind);
  end if;
  perform public.write_activity_audit(actor_id, action_code, target_key, metadata);
  return null;
exception when others then
  -- Audit failures must not change the result of existing business operations.
  raise warning 'Activity audit failed for % (%)', tg_table_name, sqlstate;
  return null;
end;
$$;

revoke all on function public.audit_business_activity() from public, anon, authenticated, service_role;

create trigger audit_user_activity after insert or update of
  pdpa_agreed, name, age, date_of_birth, nationality, vendor_id, avatar_url on public.users
  for each row execute function public.audit_business_activity();
create trigger audit_exam_result after insert on public.exam_history
  for each row execute function public.audit_business_activity();
create trigger audit_question_revision after insert on public.question_revisions
  for each row execute function public.audit_business_activity();
create trigger audit_question_deletion after delete on public.questions
  for each row execute function public.audit_business_activity();
create trigger audit_work_permit_activity after insert or update of status on public.work_permits
  for each row execute function public.audit_business_activity();
create trigger audit_supplier_pass_activity after insert or update of status on public.supplier_outsource_passes
  for each row execute function public.audit_business_activity();
create trigger audit_system_setting after insert or update of value on public.system_config
  for each row execute function public.audit_business_activity();
create trigger audit_external_submission after insert or update of status on public.external_access_applications
  for each row execute function public.audit_business_activity();

commit;
