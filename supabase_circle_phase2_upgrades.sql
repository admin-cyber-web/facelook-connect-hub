-- ═══════════════════════════════════════════════════════════════════════════
-- PHASE 2: Circle Community Upgrades (Idempotent)
-- Run this in Supabase SQL Editor AFTER Phase 1 (supabase_master_migration.sql)
-- Safe to run multiple times. Uses ADD COLUMN IF NOT EXISTS, CREATE TABLE IF NOT EXISTS,
-- DROP POLICY IF EXISTS, CREATE OR REPLACE FUNCTION.
-- ═══════════════════════════════════════════════════════════════════════════

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. CIRCLES TABLE: Category & Invite Code
-- ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE circles
  ADD COLUMN IF NOT EXISTS category text,
  ADD COLUMN IF NOT EXISTS invite_code text UNIQUE;

-- Index for category filtering and trending sort
CREATE INDEX IF NOT EXISTS idx_circles_category ON circles(category);
CREATE INDEX IF NOT EXISTS idx_circles_invite_code ON circles(invite_code);

-- Helper: generate a short unique invite code (8 chars, URL-safe)
CREATE OR REPLACE FUNCTION generate_invite_code()
RETURNS text
LANGUAGE sql
VOLATILE
AS $$
  SELECT encode(gen_random_bytes(6), 'base64url');
$$;

-- Auto-generate invite_code on circle insert if missing
CREATE OR REPLACE FUNCTION set_invite_code_on_insert()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.invite_code IS NULL THEN
    NEW.invite_code := generate_invite_code();
    -- Ensure uniqueness (retry once on collision)
    IF EXISTS (SELECT 1 FROM circles WHERE invite_code = NEW.invite_code) THEN
      NEW.invite_code := generate_invite_code();
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_set_invite_code ON circles;
CREATE TRIGGER trigger_set_invite_code
  BEFORE INSERT ON circles
  FOR EACH ROW EXECUTE FUNCTION set_invite_code_on_insert();

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. CIRCLE_POSTS TABLE: Pin/Unpin Posts + Topic Tags
-- ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE circle_posts
  ADD COLUMN IF NOT EXISTS is_pinned boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS pinned_at timestamptz,
  ADD COLUMN IF NOT EXISTS topic_tag text;

-- Index for pinned posts sorting and topic filtering
CREATE INDEX IF NOT EXISTS idx_circle_posts_pinned ON circle_posts(circle_id, is_pinned, pinned_at DESC);
CREATE INDEX IF NOT EXISTS idx_circle_posts_topic_tag ON circle_posts(circle_id, topic_tag);

-- Only one pinned post per circle at a time? Not enforced — multiple pins allowed per spec.
-- If you want single-pin, add: CREATE UNIQUE INDEX ... WHERE is_pinned = true;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. CIRCLE_RESTRICTIONS TABLE: Mute / Ban System
-- ─────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS circle_restrictions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  circle_id     uuid NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  type          text NOT NULL CHECK (type IN ('mute', 'ban')),
  reason        text,
  expires_at    timestamptz,  -- NULL = permanent
  created_by    uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (circle_id, user_id, type)
);

-- Indexes for fast lookups
CREATE INDEX IF NOT EXISTS idx_circle_restrictions_circle_user ON circle_restrictions(circle_id, user_id);
CREATE INDEX IF NOT EXISTS idx_circle_restrictions_active ON circle_restrictions(circle_id, type, expires_at)
  WHERE expires_at IS NULL OR expires_at > now();

-- RLS
ALTER TABLE circle_restrictions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "circle_restrictions_read" ON circle_restrictions;
DROP POLICY IF EXISTS "circle_restrictions_insert_admin" ON circle_restrictions;
DROP POLICY IF EXISTS "circle_restrictions_update_admin" ON circle_restrictions;
DROP POLICY IF EXISTS "circle_restrictions_delete_admin" ON circle_restrictions;

-- Anyone can read restrictions (for UI checks)
CREATE POLICY "circle_restrictions_read" ON circle_restrictions
  FOR SELECT USING (true);

-- Only admins/moderators of the circle can insert restrictions
CREATE POLICY "circle_restrictions_insert_admin" ON circle_restrictions
  FOR INSERT WITH CHECK (
    EXISTS (
      SELECT 1 FROM circle_members cm
      WHERE cm.circle_id = circle_restrictions.circle_id
        AND cm.user_id = auth.uid()
        AND cm.role IN ('admin', 'moderator')
    )
  );

-- Only admins/moderators can update (e.g., extend expiry)
CREATE POLICY "circle_restrictions_update_admin" ON circle_restrictions
  FOR UPDATE USING (
    EXISTS (
      SELECT 1 FROM circle_members cm
      WHERE cm.circle_id = circle_restrictions.circle_id
        AND cm.user_id = auth.uid()
        AND cm.role IN ('admin', 'moderator')
    )
  ) WITH CHECK (
    EXISTS (
      SELECT 1 FROM circle_members cm
      WHERE cm.circle_id = circle_restrictions.circle_id
        AND cm.user_id = auth.uid()
        AND cm.role IN ('admin', 'moderator')
    )
  );

-- Only admins/moderators can delete (unmute/unban)
CREATE POLICY "circle_restrictions_delete_admin" ON circle_restrictions
  FOR DELETE USING (
    EXISTS (
      SELECT 1 FROM circle_members cm
      WHERE cm.circle_id = circle_restrictions.circle_id
        AND cm.user_id = auth.uid()
        AND cm.role IN ('admin', 'moderator')
    )
  );

-- Realtime
DO $$
BEGIN
  BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE circle_restrictions; EXCEPTION WHEN duplicate_object THEN NULL; END;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. HELPER FUNCTION: Check if user can post/comment in a circle
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION can_participate_in_circle(p_circle_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM circle_restrictions cr
    WHERE cr.circle_id = p_circle_id
      AND cr.user_id = p_user_id
      AND cr.type = 'ban'
      AND (cr.expires_at IS NULL OR cr.expires_at > now())
  ) AND NOT EXISTS (
    SELECT 1 FROM circle_restrictions cr
    WHERE cr.circle_id = p_circle_id
      AND cr.user_id = p_user_id
      AND cr.type = 'mute'
      AND (cr.expires_at IS NULL OR cr.expires_at > now())
  );
$$;

REVOKE ALL ON FUNCTION can_participate_in_circle(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION can_participate_in_circle(uuid, uuid) TO authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. HELPER FUNCTION: Check if user is admin/moderator (respects hierarchy)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION get_user_circle_role(p_circle_id uuid, p_user_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM circle_members
  WHERE circle_id = p_circle_id AND user_id = p_user_id
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION get_user_circle_role(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION get_user_circle_role(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION can_moderate_circle(p_circle_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM circle_members
    WHERE circle_id = p_circle_id
      AND user_id = p_user_id
      AND role IN ('admin', 'moderator')
  );
$$;

REVOKE ALL ON FUNCTION can_moderate_circle(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION can_moderate_circle(uuid, uuid) TO authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. HELPER FUNCTION: Can target user be muted/banned? (Role hierarchy)
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION can_restrict_user(p_circle_id uuid, p_actor_id uuid, p_target_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    -- Actor must be admin or moderator
    EXISTS (
      SELECT 1 FROM circle_members cm
      WHERE cm.circle_id = p_circle_id
        AND cm.user_id = p_actor_id
        AND cm.role IN ('admin', 'moderator')
    )
    AND
    -- Target must exist in circle
    EXISTS (
      SELECT 1 FROM circle_members cm
      WHERE cm.circle_id = p_circle_id
        AND cm.user_id = p_target_id
    )
    AND
    -- Cannot restrict creator (role = 'admin' AND created_by = target)
    NOT EXISTS (
      SELECT 1 FROM circles c
      WHERE c.id = p_circle_id
        AND c.created_by = p_target_id
    )
    AND
    -- Moderators can only restrict plain members (not other admins/moderators)
    (
      (SELECT role FROM circle_members WHERE circle_id = p_circle_id AND user_id = p_actor_id) = 'admin'
      OR
      (SELECT role FROM circle_members WHERE circle_id = p_circle_id AND user_id = p_target_id) = 'member'
    );
$$;

REVOKE ALL ON FUNCTION can_restrict_user(uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION can_restrict_user(uuid, uuid, uuid) TO authenticated;

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. CIRCLE_POST_COMMENTS: Already has parent_id for nested replies (Phase 1)
--    Ensure index exists for nested reply queries
-- ─────────────────────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS circle_post_comments_parent_id_idx ON circle_post_comments(parent_id);

-- ─────────────────────────────────────────────────────────────────────────────
-- 8. UPDATE CIRCLE_POSTS RLS: Respect mute/ban when inserting posts/comments
-- ─────────────────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "circle_posts_insert_auth" ON circle_posts;
CREATE POLICY "circle_posts_insert_auth" ON circle_posts
  FOR INSERT WITH CHECK (
    auth.uid() = author_id
    AND can_participate_in_circle(circle_id, author_id)
  );

DROP POLICY IF EXISTS "circle_comments_insert_own" ON circle_post_comments;
CREATE POLICY "circle_comments_insert_own" ON circle_post_comments
  FOR INSERT WITH CHECK (
    auth.uid() = author_id
    AND can_participate_in_circle(post_id, author_id)  -- post_id here, need to get circle_id
  );

-- Fix: circle_post_comments needs circle_id check. Use a helper:
DROP POLICY IF EXISTS "circle_comments_insert_own" ON circle_post_comments;
CREATE POLICY "circle_comments_insert_own" ON circle_post_comments
  FOR INSERT WITH CHECK (
    auth.uid() = author_id
    AND can_participate_in_circle(
      (SELECT circle_id FROM circle_posts WHERE id = circle_post_comments.post_id),
      author_id
    )
  );

-- ─────────────────────────────────────────────────────────────────────────────
-- 9. CIRCLE_POST_VIEWS: Ensure realtime (already in master, defensive)
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
BEGIN
  BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE circle_post_views; EXCEPTION WHEN duplicate_object THEN NULL; END;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 10. CIRCLE_JOIN_REQUESTS: Ensure exists (from Phase 1 security patch)
-- ─────────────────────────────────────────────────────────────────────────────
-- If not already created, this ensures the table exists with proper structure
CREATE TABLE IF NOT EXISTS circle_join_requests (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  circle_id     uuid NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (circle_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_circle_join_requests_circle_status ON circle_join_requests(circle_id, status, created_at DESC);

ALTER TABLE circle_join_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "circle_join_requests_select" ON circle_join_requests;
DROP POLICY IF EXISTS "circle_join_requests_insert" ON circle_join_requests;
DROP POLICY IF EXISTS "circle_join_requests_update" ON circle_join_requests;

CREATE POLICY "circle_join_requests_select" ON circle_join_requests
  FOR SELECT USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM circle_members cm
      WHERE cm.circle_id = circle_join_requests.circle_id
        AND cm.user_id = auth.uid()
        AND cm.role IN ('admin', 'moderator')
    )
  );

CREATE POLICY "circle_join_requests_insert" ON circle_join_requests
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "circle_join_requests_update" ON circle_join_requests
  FOR UPDATE USING (
    EXISTS (
      SELECT 1 FROM circle_members cm
      WHERE cm.circle_id = circle_join_requests.circle_id
        AND cm.user_id = auth.uid()
        AND cm.role IN ('admin', 'moderator')
    )
  ) WITH CHECK (
    EXISTS (
      SELECT 1 FROM circle_members cm
      WHERE cm.circle_id = circle_join_requests.circle_id
        AND cm.user_id = auth.uid()
        AND cm.role IN ('admin', 'moderator')
    )
  );

DO $$
BEGIN
  BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE circle_join_requests; EXCEPTION WHEN duplicate_object THEN NULL; END;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 11. CIRCLES RLS: Admins/Moderators can update circle (for category, invite_code, etc.)
-- ─────────────────────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "circles_update_admin" ON circles;
CREATE POLICY "circles_update_admin" ON circles
  FOR UPDATE USING (
    EXISTS (
      SELECT 1 FROM circle_members cm
      WHERE cm.circle_id = circles.id
        AND cm.user_id = auth.uid()
        AND cm.role IN ('admin', 'moderator')
    )
  ) WITH CHECK (
    EXISTS (
      SELECT 1 FROM circle_members cm
      WHERE cm.circle_id = circles.id
        AND cm.user_id = auth.uid()
        AND cm.role IN ('admin', 'moderator')
    )
  );

-- ─────────────────────────────────────────────────────────────────────────────
-- 12. CATEGORY ENUM / CONSTRAINT (optional - for data integrity)
-- ─────────────────────────────────────────────────────────────────────────────
-- Valid categories: Comedy, Shayari & Poetry, Nostalgia, Movies & Music, Cricket & Sports, Local & City, Tech & Creators, General
-- Add check constraint if you want strict validation (commented out for flexibility)
-- ALTER TABLE circles DROP CONSTRAINT IF EXISTS circles_category_check;
-- ALTER TABLE circles ADD CONSTRAINT circles_category_check CHECK (
--   category IS NULL OR category IN (
--     'Comedy', 'Shayari & Poetry', 'Nostalgia', 'Movies & Music',
--     'Cricket & Sports', 'Local & City', 'Tech & Creators', 'General'
--   )
-- );

-- ─────────────────────────────────────────────────────────────────────────────
-- DONE
-- ═══════════════════════════════════════════════════════════════════════════