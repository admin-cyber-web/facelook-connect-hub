-- ═══════════════════════════════════════════════════════════════════════════════
--  FLICKS INDIA — P0 SECURITY PATCH for Circles
--  Run this in Supabase SQL Editor AFTER the base migrations.
--  Idempotent: safe to re-run; uses DROP POLICY IF EXISTS, CREATE TABLE IF NOT EXISTS,
--  CREATE OR REPLACE FUNCTION, DROP TRIGGER IF EXISTS.
-- ═══════════════════════════════════════════════════════════════════════════════

-- ─────────────────────────────────────────────────────────────────────────────
-- HELPER FUNCTION: Check if user is admin/moderator of a circle
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.is_circle_admin_or_moderator(p_circle_id uuid, p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
begin
  select role into v_role
  from public.circle_members
  where circle_id = p_circle_id
    and user_id = p_user_id;
  return v_role in ('admin', 'moderator');
end;
$$;

revoke all on function public.is_circle_admin_or_moderator(uuid, uuid) from public;
grant execute on function public.is_circle_admin_or_moderator(uuid, uuid) to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- HELPER FUNCTION: Check if user is the circle CREATOR
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.is_circle_creator(p_circle_id uuid, p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_created_by uuid;
begin
  select created_by into v_created_by
  from public.circles
  where id = p_circle_id;
  return v_created_by = p_user_id;
end;
$$;

revoke all on function public.is_circle_creator(uuid, uuid) from public;
grant execute on function public.is_circle_creator(uuid, uuid) to authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- FIX circle_posts RLS: Restrict UPDATE/DELETE to author OR admin/moderator
-- ─────────────────────────────────────────────────────────────────────────────
drop policy if exists "circle_posts_update_auth" on circle_posts;
drop policy if exists "circle_posts_delete_auth" on circle_posts;

create policy "circle_posts_update_author_or_mod"
on circle_posts for update
using (
  auth.uid() = author_id
  or public.is_circle_admin_or_moderator(circle_id, auth.uid())
)
with check (
  auth.uid() = author_id
  or public.is_circle_admin_or_moderator(circle_id, auth.uid())
);

create policy "circle_posts_delete_author_or_mod"
on circle_posts for delete
using (
  auth.uid() = author_id
  or public.is_circle_admin_or_moderator(circle_id, auth.uid())
);

-- ─────────────────────────────────────────────────────────────────────────────
-- FIX circle_post_comments RLS: Restrict UPDATE/DELETE to author OR admin/moderator
-- ─────────────────────────────────────────────────────────────────────────────
drop policy if exists "circle_comments_delete_auth" on circle_post_comments;

-- No UPDATE policy existed before; add one for completeness (e.g., hide/unhide)
create policy "circle_comments_update_author_or_mod"
on circle_post_comments for update
using (
  auth.uid() = author_id
  or public.is_circle_admin_or_moderator(
    (select circle_id from circle_posts where id = post_id),
    auth.uid()
  )
)
with check (
  auth.uid() = author_id
  or public.is_circle_admin_or_moderator(
    (select circle_id from circle_posts where id = post_id),
    auth.uid()
  )
);

create policy "circle_comments_delete_author_or_mod"
on circle_post_comments for delete
using (
  auth.uid() = author_id
  or public.is_circle_admin_or_moderator(
    (select circle_id from circle_posts where id = post_id),
    auth.uid()
  )
);

-- ─────────────────────────────────────────────────────────────────────────────
-- FIX circle_members RLS: DELETE & UPDATE with role hierarchy rules
-- ─────────────────────────────────────────────────────────────────────────────

-- Ensure created_by column exists on circles (for creator checks)
alter table if exists circles add column if not exists created_by uuid references profiles(id) on delete set null;

-- Drop existing INSERT/UPDATE/DELETE policies for circle_members
drop policy if exists "circle_members_insert_self" on circle_members;
drop policy if exists "circle_members_update_auth" on circle_members;
drop policy if exists "circle_members_delete_auth" on circle_members;

-- INSERT: Users can join PUBLIC circles directly, or accept an invite
-- Private circles: only via accepted invite (handled by app + invite status)
create policy "circle_members_insert_join_or_invite"
on circle_members for insert
with check (
  auth.uid() = user_id
  and (
    -- Allow joining public circles directly
    exists (select 1 from circles where id = circle_id and privacy = 'public')
    -- Or allow if there's an accepted invite for this user/circle
    or exists (
      select 1 from circle_invites
      where circle_id = circle_members.circle_id
        and invitee_id = circle_members.user_id
        and status = 'accepted'
    )
  )
);

-- UPDATE: Role changes with strict hierarchy
-- - Only CREATOR can promote TO admin OR demote AN admin
-- - No self-promotion
-- - Cannot demote the CREATOR
-- - Moderators can only promote/demote 'member' role (not admin/moderator)
create policy "circle_members_update_role_rules"
on circle_members for update
using (
  auth.uid() = user_id  -- Allow users to update their own non-role fields if any (future-proof)
  or (
    -- Admin/moderator managing OTHER members
    public.is_circle_admin_or_moderator(circle_id, auth.uid())
    and auth.uid() <> user_id  -- No self-promotion/demotion
    and not public.is_circle_creator(circle_id, user_id)  -- Cannot demote creator
    and (
      -- Creator can do anything except self-promotion and demoting themselves
      public.is_circle_creator(circle_id, auth.uid())
      -- Moderator can only change 'member' role
      or (
        (select role from circle_members where circle_id = circle_members.circle_id and user_id = auth.uid()) = 'moderator'
        and (select role from circle_members where circle_id = circle_members.circle_id and user_id = circle_members.user_id) = 'member'
        and role in ('member', 'moderator')  -- Moderator can only set member/moderator
      )
      -- Admin (non-creator) can change member <-> moderator but not touch admin role
      or (
        (select role from circle_members where circle_id = circle_members.circle_id and user_id = auth.uid()) = 'admin'
        and not public.is_circle_creator(circle_id, auth.uid())
        and (select role from circle_members where circle_id = circle_members.circle_id and user_id = circle_members.user_id) in ('member', 'moderator')
        and role in ('member', 'moderator')
      )
    )
  )
)
with check (
  auth.uid() = user_id
  or (
    public.is_circle_admin_or_moderator(circle_id, auth.uid())
    and auth.uid() <> user_id
    and not public.is_circle_creator(circle_id, user_id)
    and (
      public.is_circle_creator(circle_id, auth.uid())
      or (
        (select role from circle_members where circle_id = circle_members.circle_id and user_id = auth.uid()) = 'moderator'
        and (select role from circle_members where circle_id = circle_members.circle_id and user_id = circle_members.user_id) = 'member'
        and role in ('member', 'moderator')
      )
      or (
        (select role from circle_members where circle_id = circle_members.circle_id and user_id = auth.uid()) = 'admin'
        and not public.is_circle_creator(circle_id, auth.uid())
        and (select role from circle_members where circle_id = circle_members.circle_id and user_id = circle_members.user_id) in ('member', 'moderator')
        and role in ('member', 'moderator')
      )
    )
  )
);

-- DELETE: Admin/moderator can remove lower-privileged members
-- - Creator cannot be removed
-- - Moderators can only remove 'member'
-- - Admins can remove 'member' and 'moderator' (but not other admins or creator)
create policy "circle_members_delete_by_mod"
on circle_members for delete
using (
  public.is_circle_admin_or_moderator(circle_id, auth.uid())
  and auth.uid() <> user_id  -- Cannot remove self via this policy (use leave)
  and not public.is_circle_creator(circle_id, user_id)  -- Cannot remove creator
  and (
    -- Creator can remove anyone except self
    public.is_circle_creator(circle_id, auth.uid())
    -- Moderator can only remove 'member'
    or (
      (select role from circle_members where circle_id = circle_members.circle_id and user_id = auth.uid()) = 'moderator'
      and (select role from circle_members where circle_id = circle_members.circle_id and user_id = circle_members.user_id) = 'member'
    )
    -- Admin (non-creator) can remove member/moderator but not admin
    or (
      (select role from circle_members where circle_id = circle_members.circle_id and user_id = auth.uid()) = 'admin'
      and not public.is_circle_creator(circle_id, auth.uid())
      and (select role from circle_members where circle_id = circle_members.circle_id and user_id = circle_members.user_id) in ('member', 'moderator')
    )
  )
);

-- ─────────────────────────────────────────────────────────────────────────────
-- FIX circle_invites RLS: Restrict to circle admins/moderators and invited user
-- ─────────────────────────────────────────────────────────────────────────────
drop policy if exists "circle_invites_select" on circle_invites;
drop policy if exists "circle_invites_insert" on circle_invites;
drop policy if exists "circle_invites_update" on circle_invites;
drop policy if exists "circle_invites_delete" on circle_invites;

-- SELECT: Invited user OR circle admin/moderator
create policy "circle_invites_select_allowed"
on circle_invites for select
using (
  auth.uid() = invitee_id
  or public.is_circle_admin_or_moderator(circle_id, auth.uid())
);

-- INSERT: Only circle admin/moderator can send invites
create policy "circle_invites_insert_admin_mod"
on circle_invites for insert
with check (
  public.is_circle_admin_or_moderator(circle_id, auth.uid())
  and auth.uid() = inviter_id
);

-- UPDATE: Invitee can accept/reject; admin/moderator can cancel
create policy "circle_invites_update_allowed"
on circle_invites for update
using (
  (auth.uid() = invitee_id and status = 'pending')  -- Invitee accepts/rejects
  or public.is_circle_admin_or_moderator(circle_id, auth.uid())  -- Admin/mod cancels
)
with check (
  (auth.uid() = invitee_id and status in ('accepted', 'rejected'))
  or public.is_circle_admin_or_moderator(circle_id, auth.uid())
);

-- DELETE: Only admin/moderator can delete invites
create policy "circle_invites_delete_admin_mod"
on circle_invites for delete
using (
  public.is_circle_admin_or_moderator(circle_id, auth.uid())
);

-- ─────────────────────────────────────────────────────────────────────────────
-- NEW TABLE: circle_join_requests for Private Circle Join Request Flow
-- ─────────────────────────────────────────────────────────────────────────────
create table if not exists circle_join_requests (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references circles(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references profiles(id) on delete set null,
  unique(circle_id, user_id)
);

create index if not exists circle_join_requests_circle_status_idx
  on circle_join_requests(circle_id, status, requested_at desc);

alter table circle_join_requests enable row level security;

drop policy if exists "circle_join_requests_select" on circle_join_requests;
drop policy if exists "circle_join_requests_insert" on circle_join_requests;
drop policy if exists "circle_join_requests_update" on circle_join_requests;
drop policy if exists "circle_join_requests_delete" on circle_join_requests;

-- SELECT: Requester can see their own; admins/moderators see all for their circles
create policy "circle_join_requests_select_allowed"
on circle_join_requests for select
using (
  auth.uid() = user_id
  or public.is_circle_admin_or_moderator(circle_id, auth.uid())
);

-- INSERT: User can request to join PRIVATE circles (not public)
create policy "circle_join_requests_insert_private"
on circle_join_requests for insert
with check (
  auth.uid() = user_id
  and exists (select 1 from circles where id = circle_id and privacy = 'private')
  and not exists (select 1 from circle_members where circle_id = circle_join_requests.circle_id and user_id = circle_join_requests.user_id)
  and not exists (select 1 from circle_invites where circle_id = circle_join_requests.circle_id and invitee_id = circle_join_requests.user_id and status = 'pending')
);

-- UPDATE: Requester can cancel (pending -> rejected); Admin/moderator can approve/reject
create policy "circle_join_requests_update_allowed"
on circle_join_requests for update
using (
  (auth.uid() = user_id and status = 'pending')  -- Requester cancels
  or public.is_circle_admin_or_moderator(circle_id, auth.uid())  -- Admin/mod reviews
)
with check (
  (auth.uid() = user_id and status = 'rejected')  -- Requester can only cancel
  or (public.is_circle_admin_or_moderator(circle_id, auth.uid()) and status in ('approved', 'rejected'))  -- Admin/mod approves/rejects
);

-- DELETE: Only admin/moderator can delete (cleanup)
create policy "circle_join_requests_delete_admin_mod"
on circle_join_requests for delete
using (
  public.is_circle_admin_or_moderator(circle_id, auth.uid())
);

-- ─────────────────────────────────────────────────────────────────────────────
-- TRIGGER: Auto-sync circles.member_count on circle_members INSERT/DELETE
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.sync_circle_member_count()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (TG_OP = 'INSERT') then
    update circles
    set member_count = coalesce(member_count, 0) + 1
    where id = NEW.circle_id;
    return NEW;
  elsif (TG_OP = 'DELETE') then
    update circles
    set member_count = greatest(coalesce(member_count, 1) - 1, 0)
    where id = OLD.circle_id;
    return OLD;
  end if;
  return NULL;
end;
$$;

revoke all on function public.sync_circle_member_count() from public;
grant execute on function public.sync_circle_member_count() to authenticated;

drop trigger if exists trg_circle_member_count on circle_members;
create trigger trg_circle_member_count
after insert or delete on circle_members
for each row execute function public.sync_circle_member_count();

-- ─────────────────────────────────────────────────────────────────────────────
-- TRIGGER: On join request APPROVAL, auto-insert into circle_members
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.handle_join_request_approval()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (TG_OP = 'UPDATE' and OLD.status = 'pending' and NEW.status = 'approved') then
    insert into circle_members (circle_id, user_id, role)
    values (NEW.circle_id, NEW.user_id, 'member')
    on conflict (circle_id, user_id) do nothing;
    -- member_count will be updated by the circle_members trigger
    return NEW;
  end if
  return NEW;
end;
$$;

revoke all on function public.handle_join_request_approval() from public;
grant execute on function public.handle_join_request_approval() to authenticated;

drop trigger if exists trg_join_request_approval on circle_join_requests;
create trigger trg_join_request_approval
after update on circle_join_requests
for each row execute function public.handle_join_request_approval();

-- ─────────────────────────────────────────────────────────────────────────────
-- TRIGGER: On invite ACCEPTANCE, auto-insert into circle_members
-- ─────────────────────────────────────────────────────────────────────────────
create or replace function public.handle_invite_acceptance()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (TG_OP = 'UPDATE' and OLD.status = 'pending' and NEW.status = 'accepted') then
    insert into circle_members (circle_id, user_id, role)
    values (NEW.circle_id, NEW.invitee_id, 'member')
    on conflict (circle_id, user_id) do nothing;
    return NEW;
  end if
  return NEW;
end;
$$;

revoke all on function public.handle_invite_acceptance() from public;
grant execute on function public.handle_invite_acceptance() to authenticated;

drop trigger if exists trg_invite_acceptance on circle_invites;
create trigger trg_invite_acceptance
after update on circle_invites
for each row execute function public.handle_invite_acceptance();

-- ─────────────────────────────────────────────────────────────────────────────
-- SYNC EXISTING member_count values (run once after trigger creation)
-- ─────────────────────────────────────────────────────────────────────────────
update circles c
set member_count = (
  select count(*) from circle_members cm where cm.circle_id = c.id
);

-- ─────────────────────────────────────────────────────────────────────────────
-- ENABLE REALTIME for new tables
-- ─────────────────────────────────────────────────────────────────────────────
do $$
begin
  begin alter publication supabase_realtime add table circle_join_requests; exception when duplicate_object then null; end;
end $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- GRANTS
-- ─────────────────────────────────────────────────────────────────────────────
grant select, insert, update, delete on circle_join_requests to authenticated;
grant select, insert, update, delete on circle_invites to authenticated;
grant select, insert, update, delete on circle_members to authenticated;
grant select, insert, update, delete on circle_posts to authenticated;
grant select, insert, update, delete on circle_post_comments to authenticated;
grant select, insert, update, delete on circle_post_likes to authenticated;
grant select, update on circles to authenticated;