-- User profile: avatar image and per-account preferences.
ALTER TABLE accounts
  ADD COLUMN avatar bytea,
  ADD COLUMN avatar_type text,
  ADD COLUMN avatar_updated_at timestamptz,
  ADD COLUMN profile_settings jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE accounts ADD CONSTRAINT accounts_avatar_valid CHECK (
  (avatar IS NULL AND avatar_type IS NULL)
  OR (avatar IS NOT NULL AND avatar_type IN ('image/png','image/jpeg','image/webp')
      AND octet_length(avatar) BETWEEN 1 AND 2097152)
);
