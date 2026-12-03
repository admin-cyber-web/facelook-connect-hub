-- ============================================================
-- FACELOOK CHAT PREFERENCES — per-conversation state
-- Run this once in the Supabase SQL Editor.
--
-- One row per (user, contact) pair, owned by the user, holding:
--   is_muted   → Mute / Unmute from the swipe tray or 3-dot menu
--   is_hidden  → Hide action; hidden chats live under Menu → Archive
--   cleared_at → "Delete" on the swipe tray: the conversation stays out of
--                the list until a newer message arrives
-- Local storage is only a cache; these rows are the source of truth so the
-- state survives reinstalls and other devices.
-- ============================================================

create table if not exists public.chat_preferences (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references profiles(id) on delete cascade,
  contact_id  uuid not null references profiles(id) on delete cascade,
  is_muted    boolean not null default false,
  is_hidden   boolean not null default false,
  cleared_at  timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (user_id, contact_id)
);

create index if not exists chat_preferences_user_idx
  on public.chat_preferences (user_id);

alter table public.chat_preferences enable row level security;

drop policy if exists "Users can read own chat preferences"   on public.chat_preferences;
drop policy if exists "Users can insert own chat preferences" on public.chat_preferences;
drop policy if exists "Users can update own chat preferences" on public.chat_preferences;
drop policy if exists "Users can delete own chat preferences" on public.chat_preferences;

create policy "Users can read own chat preferences"
  on public.chat_preferences for select
  using (auth.uid() = user_id);

create policy "Users can insert own chat preferences"
  on public.chat_preferences for insert
  with check (auth.uid() = user_id);

create policy "Users can update own chat preferences"
  on public.chat_preferences for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete own chat preferences"
  on public.chat_preferences for delete
  using (auth.uid() = user_id);
