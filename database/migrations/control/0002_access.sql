CREATE TABLE resource_policies (
  generation_id TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  resource_kind TEXT NOT NULL CHECK (resource_kind IN ('DOCUMENT','KNOWLEDGE')),
  current_version_id TEXT NOT NULL,
  policy_revision INTEGER NOT NULL CHECK (policy_revision >= 1),
  classification TEXT NOT NULL CHECK (classification IN ('PUBLIC','RESTRICTED','PRIVATE')),
  lifecycle TEXT NOT NULL CHECK (lifecycle IN ('PENDING','ACTIVE','BLOCKED','DELETED')),
  identity_locked INTEGER NOT NULL CHECK (identity_locked IN (0,1)),
  -- Structural size for quota accounting, not filename or contents.
  original_bytes INTEGER NOT NULL DEFAULT 0
    CHECK (original_bytes BETWEEN 0 AND 10000000),
  -- Source-derived knowledge guard; standalone/curated fact uses NULL.
  parent_document_id TEXT,
  parent_document_version_id TEXT,
  parent_policy_revision INTEGER CHECK (parent_policy_revision >= 1),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL CHECK (updated_at >= created_at),
  PRIMARY KEY (generation_id, resource_id),
  UNIQUE (generation_id, current_version_id),
  FOREIGN KEY (generation_id, parent_document_id)
    REFERENCES resource_policies(generation_id, resource_id),
  CHECK (identity_locked = 0 OR classification = 'PRIVATE'),
  CHECK (resource_kind = 'DOCUMENT' OR original_bytes = 0),
  CHECK (
    (parent_document_id IS NULL AND parent_document_version_id IS NULL
       AND parent_policy_revision IS NULL) OR
    (resource_kind = 'KNOWLEDGE' AND parent_document_id IS NOT NULL
       AND parent_document_version_id IS NOT NULL AND parent_policy_revision IS NOT NULL
       AND parent_document_id <> resource_id)
  )
) STRICT;

CREATE INDEX resource_policies_owner_list
  ON resource_policies(generation_id, resource_kind, lifecycle, classification, updated_at);

CREATE INDEX resource_policies_children
  ON resource_policies(generation_id, parent_document_id);

CREATE TABLE restricted_grants (
  grant_id TEXT PRIMARY KEY NOT NULL,
  generation_id TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES owner_accounts(owner_id),
  token_digest BLOB NOT NULL UNIQUE CHECK (length(token_digest) = 32),
  digest_key_version INTEGER NOT NULL CHECK (digest_key_version >= 1),
  status TEXT NOT NULL CHECK (status IN ('ACTIVE','REVOKED','EXPIRED')),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK (expires_at > created_at),
  revoked_at INTEGER CHECK (revoked_at IS NULL OR revoked_at >= created_at),
  UNIQUE (grant_id, generation_id),
  CHECK (status <> 'REVOKED' OR revoked_at IS NOT NULL)
) STRICT;

CREATE INDEX grants_expiry ON restricted_grants(status, expires_at);

CREATE INDEX grants_owner ON restricted_grants(owner_id, created_at);

CREATE TABLE grant_scopes (
  grant_id TEXT NOT NULL,
  generation_id TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  version_id TEXT NOT NULL,
  policy_revision INTEGER NOT NULL CHECK (policy_revision >= 1),
  action TEXT NOT NULL CHECK (action IN ('VIEW_CONTENT','DOWNLOAD_ORIGINAL')),
  PRIMARY KEY (grant_id, resource_id, version_id, action),
  FOREIGN KEY (grant_id, generation_id)
    REFERENCES restricted_grants(grant_id, generation_id),
  FOREIGN KEY (generation_id, resource_id)
    REFERENCES resource_policies(generation_id, resource_id)
) STRICT;

CREATE INDEX grant_scopes_resource
  ON grant_scopes(generation_id, resource_id, version_id);

CREATE TABLE grant_sessions (
  grant_session_id TEXT PRIMARY KEY NOT NULL,
  grant_id TEXT NOT NULL REFERENCES restricted_grants(grant_id),
  session_digest BLOB NOT NULL UNIQUE CHECK (length(session_digest) = 32),
  digest_key_version INTEGER NOT NULL CHECK (digest_key_version >= 1),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK (expires_at > created_at),
  revoked_at INTEGER CHECK (revoked_at IS NULL OR revoked_at >= created_at)
) STRICT;

CREATE INDEX grant_sessions_grant ON grant_sessions(grant_id, revoked_at, expires_at);

CREATE INDEX grant_sessions_expiry ON grant_sessions(expires_at);

-- Names are sealed outside the database. A retry never reveals a link secret again.
CREATE TABLE grant_labels (
 grant_id TEXT PRIMARY KEY REFERENCES restricted_grants(grant_id),
 request_id TEXT NOT NULL UNIQUE,
 label BLOB NOT NULL
) STRICT;

CREATE TRIGGER validate_scope BEFORE INSERT ON grant_scopes
WHEN NOT EXISTS (
 SELECT 1 FROM resource_policies p
 WHERE p.generation_id=NEW.generation_id AND p.resource_id=NEW.resource_id
 AND p.current_version_id=NEW.version_id AND p.policy_revision=NEW.policy_revision
 AND p.classification='RESTRICTED' AND p.identity_locked=0 AND p.lifecycle='ACTIVE'
 AND p.parent_document_id IS NULL
 AND ((p.resource_kind='DOCUMENT' AND NEW.action='DOWNLOAD_ORIGINAL')
 OR (p.resource_kind='KNOWLEDGE' AND NEW.action='VIEW_CONTENT'))
)
BEGIN SELECT RAISE(ABORT,'Unshareable scope'); END;
