BEGIN;

-- Add invite_code to circles table
ALTER TABLE circles
  ADD COLUMN invite_code varchar(255) NULL;

-- Add is_pinned and topic_tag to circle_posts
ALTER TABLE circle_posts
  ADD COLUMN is_pinned boolean NOT NULL DEFAULT false,
  ADD COLUMN topic_tag varchar(50) NULL;

-- Add parent_comment_id to circle_post_comments for nested replies
ALTER TABLE circle_post_comments
  ADD COLUMN parent_comment_id uuid NULL REFERENCES circle_post_comments(id) ON DELETE CASCADE;

-- Create circle_restrictions table for mute/ban
CREATE TABLE circle_restrictions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  circle_id uuid NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('mute', 'ban')),
  reason text NULL,
  expires_at timestamptz NULL,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  -- RLS: Only the user themselves, circle admins/mods, or the creator can see their own restriction
  CONSTRAINT circle_restrictions_user_check CHECK (
    (auth.uid() = user_id) OR
    (auth.uid() IN (
      SELECT admin_id FROM circles WHERE id = circle_restrictions.circle_id
    )) OR
    (auth.uid() = (SELECT created_by FROM circles WHERE id = circle_restrictions.circle_id))
  )
);

-- RLS policy for circle_restrictions: allow read only for users who are admins/mods/creator or the restricted user
CREATE POLICY "Allow read for admins, moderators, creator, or the restricted user" ON circle_restrictions
  FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id OR
    auth.uid() IN (
      SELECT admin_id FROM circles WHERE id = circle_restrictions.circle_id
    ) OR
    auth.uid() = (SELECT created_by FROM circles WHERE id = circle_restrictions.circle_id)
  );

-- RLS policy for circle_restrictions: allow insert only for admins/mods/creator
CREATE POLICY "Allow insert for admins, moderators, creator" ON circle_restrictions
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() IN (
      SELECT admin_id FROM circles WHERE id = NEW.circle_id
    ) OR
    auth.uid() = (SELECT created_by FROM circles WHERE id = NEW.circle_id)
  );

-- RLS policy for circle_restrictions: allow update only for admins/mods/creator
CREATE POLICY "Allow update for admins, moderators, creator" ON circle_restrictions
  FOR UPDATE
  TO authenticated
  USING (
    auth.uid() IN (
      SELECT admin_id FROM circles WHERE id = OLD.circle_id
    ) OR
    auth.uid() = (SELECT created_by FROM circles WHERE id = OLD.circle_id)
  );

-- RLS policy for circle_restrictions: allow delete only for admins/mods/creator
CREATE POLICY "Allow delete for admins, moderators, creator" ON circle_restrictions
  FOR DELETE
  TO authenticated
  USING (
    auth.uid() IN (
      SELECT admin_id FROM circles WHERE id = OLD.circle_id
    ) OR
    auth.uid() = (SELECT created_by FROM circles WHERE id = OLD.circle_id)
  );

COMMIT;