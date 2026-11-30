-- ═══════════════════════════════════════════════════════════
-- Circle Comment Reactions Setup (Phase 2)
-- Run this in Supabase SQL Editor
-- ═══════════════════════════════════════════════════════════

-- 1. circle_comment_reactions table
create table if not exists public.circle_comment_reactions (
  id              uuid primary key default gen_random_uuid(),
  comment_id      uuid not null references public.circle_post_comments(id) on delete cascade,
  user_id         uuid not null references auth.users(id) on delete cascade,
  emoji           text not null,
  created_at      timestamptz not null default now(),
  unique (comment_id, user_id, emoji)
);

alter table public.circle_comment_reactions enable row level security;

create policy if not exists "Users can read circle comment reactions"
  on public.circle_comment_reactions for select using (true);

create policy if not exists "Users can insert own circle comment reactions"
  on public.circle_comment_reactions for insert with check (auth.uid() = user_id);

create policy if not exists "Users can delete own circle comment reactions"
  on public.circle_comment_reactions for delete using (auth.uid() = user_id);

-- 2. Enable realtime for the table
alter publication supabase_realtime add table public.circle_comment_reactions;

-- 3. Add reaction_counts cache column to circle_post_comments (optional optimization)
alter table public.circle_post_comments
  add column if not exists reaction_counts jsonb not null default '{}'::jsonb;