CREATE TABLE owner_accounts (
  owner_id TEXT PRIMARY KEY NOT NULL CHECK (owner_id = 'owner'),
  firebase_uid TEXT NOT NULL UNIQUE,
  enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
  auth_epoch INTEGER NOT NULL CHECK (auth_epoch >= 1),
  created_at INTEGER NOT NULL CHECK (created_at >= 0),
  updated_at INTEGER NOT NULL CHECK (updated_at >= created_at)
) STRICT;

CREATE TABLE owner_sessions (
  session_id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL REFERENCES owner_accounts(owner_id),
  token_digest BLOB NOT NULL UNIQUE CHECK (length(token_digest) = 32),
  digest_key_version INTEGER NOT NULL CHECK (digest_key_version >= 1),
  auth_epoch INTEGER NOT NULL CHECK (auth_epoch >= 1),
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL CHECK (last_seen_at >= created_at),
  idle_expires_at INTEGER NOT NULL CHECK (idle_expires_at > created_at),
  absolute_expires_at INTEGER NOT NULL
    CHECK (absolute_expires_at >= idle_expires_at),
  revoked_at INTEGER CHECK (revoked_at IS NULL OR revoked_at >= created_at)
) STRICT;

CREATE INDEX owner_sessions_expiry
  ON owner_sessions(absolute_expires_at, idle_expires_at);

CREATE INDEX owner_sessions_owner
  ON owner_sessions(owner_id, auth_epoch, revoked_at);

CREATE TABLE login_buckets (
  bucket_digest BLOB NOT NULL CHECK (length(bucket_digest) = 32),
  window_start INTEGER NOT NULL,
  attempts INTEGER NOT NULL CHECK (attempts >= 0),
  blocked_until INTEGER,
  expires_at INTEGER NOT NULL CHECK (expires_at > window_start),
  PRIMARY KEY (bucket_digest, window_start)
) STRICT;

CREATE INDEX login_buckets_expiry ON login_buckets(expires_at);
