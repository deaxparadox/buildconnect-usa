-- Notifications feature, step 2 of 3: trigger functions + triggers.
-- See docs/specs/2026-07-18-notifications.md.
--
-- All trigger functions are SECURITY DEFINER so they can INSERT into
-- public.notifications even though that table carries no direct grant.
-- Each function also sets search_path=public to prevent search-path
-- injection (same hardening used throughout this codebase).

-- ── Trigger 1: Project Like ────────────────────────────────────────────────
-- Fires after a row is inserted into project_likes.
-- Notifies the project owner when someone else likes their project.

create or replace function public.notify_on_project_like()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  v_owner_user_id uuid;
  v_project_title text;
  v_liker_company text;
begin
  select cp.user_id, p.title
    into v_owner_user_id, v_project_title
  from public.projects p
  join public.contractor_profiles cp on cp.id = p.contractor_id
  where p.id = new.project_id;

  -- Self-like: no notification
  if v_owner_user_id = new.user_id then
    return new;
  end if;

  select company_name into v_liker_company
  from public.contractor_profiles
  where user_id = new.user_id;

  insert into public.notifications (user_id, type, title, body, link)
  values (
    v_owner_user_id,
    'project_liked',
    coalesce(v_liker_company, 'Someone') || ' liked your project',
    v_project_title,
    '/feed'
  );

  return new;
end;
$$;

create trigger trg_notify_on_project_like
after insert on public.project_likes
for each row
execute function public.notify_on_project_like();

-- ── Trigger 2: Project Comment ─────────────────────────────────────────────
-- Fires after a row is inserted into project_comments.
-- Notifies the project owner when someone else comments on their project.

create or replace function public.notify_on_project_comment()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  v_owner_user_id  uuid;
  v_project_title  text;
  v_commenter_name text;
begin
  select cp.user_id, p.title
    into v_owner_user_id, v_project_title
  from public.projects p
  join public.contractor_profiles cp on cp.id = p.contractor_id
  where p.id = new.project_id;

  -- Self-comment: no notification
  if v_owner_user_id = new.user_id then
    return new;
  end if;

  select company_name into v_commenter_name
  from public.contractor_profiles
  where user_id = new.user_id;

  insert into public.notifications (user_id, type, title, body, link)
  values (
    v_owner_user_id,
    'project_commented',
    coalesce(v_commenter_name, 'Someone') || ' commented on your project',
    '"' || left(trim(new.comment), 60) || '"',
    '/feed'
  );

  return new;
end;
$$;

create trigger trg_notify_on_project_comment
after insert on public.project_comments
for each row
execute function public.notify_on_project_comment();

-- ── Trigger 3: New Message ─────────────────────────────────────────────────
-- Fires after a row is inserted into messages.
-- Notifies the other participant in the conversation.
-- A second trigger on messages is valid; the existing
-- trg_update_conversation_last_message_at fires independently.

create or replace function public.notify_on_new_message()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  v_recipient_id uuid;
  v_sender_name  text;
begin
  select case
    when user_a_id = new.sender_id then user_b_id
    else user_a_id
  end
  into v_recipient_id
  from public.conversations
  where id = new.conversation_id;

  select company_name into v_sender_name
  from public.contractor_profiles
  where user_id = new.sender_id;

  insert into public.notifications (user_id, type, title, body, link)
  values (
    v_recipient_id,
    'new_message',
    'New message from ' || coalesce(v_sender_name, 'a contractor'),
    left(trim(new.body), 80),
    '/dashboard/messages/' || new.conversation_id
  );

  return new;
end;
$$;

create trigger trg_notify_on_new_message
after insert on public.messages
for each row
execute function public.notify_on_new_message();

-- ── Trigger 4: New Review ──────────────────────────────────────────────────
-- Fires after a row is inserted into reviews.
-- Notifies the reviewee (the contractor being reviewed).

create or replace function public.notify_on_new_review()
returns trigger language plpgsql security definer set search_path=public as $$
declare
  v_reviewer_name text;
  v_reviewee_slug text;
begin
  select company_name into v_reviewer_name
  from public.contractor_profiles
  where user_id = new.reviewer_id;

  select slug into v_reviewee_slug
  from public.contractor_profiles
  where user_id = new.reviewee_id;

  insert into public.notifications (user_id, type, title, body, link)
  values (
    new.reviewee_id,
    'new_review',
    coalesce(v_reviewer_name, 'Someone') || ' left you a '
      || new.rating || '-star review',
    '"' || left(trim(new.comment), 60) || '"',
    '/contractor/' || coalesce(v_reviewee_slug, '')
  );

  return new;
end;
$$;

create trigger trg_notify_on_new_review
after insert on public.reviews
for each row
execute function public.notify_on_new_review();

-- ── Trigger 5: Verification Decision ──────────────────────────────────────
-- Fires after verification_status changes on contractor_profiles.
-- WHEN clause restricts to verified/rejected transitions only -- avoids
-- firing on every other profile UPDATE and avoids a notification on the
-- initial pending/submitted state that the existing AI-check trigger
-- already handles.

create or replace function public.notify_on_verification_decision()
returns trigger language plpgsql security definer set search_path=public as $$
begin
  if new.verification_status = 'verified' then
    insert into public.notifications (user_id, type, title, body, link)
    values (
      new.user_id,
      'verification_approved',
      'Your verification was approved!',
      'Your Verified badge is now live on your profile.',
      '/contractor/' || new.slug
    );

  elsif new.verification_status = 'rejected' then
    insert into public.notifications (user_id, type, title, body, link)
    values (
      new.user_id,
      'verification_rejected',
      'Verification update from BuildConnect',
      coalesce(new.rejection_reason, 'Please review and resubmit your documents.'),
      '/dashboard/verification'
    );
  end if;

  return new;
end;
$$;

create trigger trg_notify_on_verification_decision
after update of verification_status on public.contractor_profiles
for each row
when (
  old.verification_status is distinct from new.verification_status
  and new.verification_status in ('verified', 'rejected')
)
execute function public.notify_on_verification_decision();

-- Prevent direct execute grants; these functions are invoked exclusively
-- by their triggers (which run as the table owner), not by any role directly.
revoke execute on function public.notify_on_project_like() from public;
revoke execute on function public.notify_on_project_comment() from public;
revoke execute on function public.notify_on_new_message() from public;
revoke execute on function public.notify_on_new_review() from public;
revoke execute on function public.notify_on_verification_decision() from public;
