-- Persistent rate limiting / temporary lockout for password login and
-- one-time codes. Keys are SHA-256 hashes of the scoped identifier
-- (account, mobile, or IP); no raw identifier is stored here.
CREATE TABLE auth_rate_limits(
  scope text NOT NULL,
  key_hash bytea NOT NULL,
  failures integer NOT NULL DEFAULT 0,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(scope,key_hash)
);
CREATE INDEX auth_rate_limits_updated ON auth_rate_limits(updated_at);
