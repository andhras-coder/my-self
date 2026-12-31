# MySelf AI — Database Design Document

**Version:** 1.0  
**Date:** 31 December 2026  
**Product owner:** Muni Reddy  
**Approved inputs:** MySelf AI PRD v1.0 and System Design Architecture v1.0  
**Status:** Database design proposal; owner review pending  
**Authorization:** Design documentation only. No application development, cloud resources, paid services, deployment, production migration, live database or real confidential data upload is authorized.

## Document control

| Revision | Date | Description | Status |
|---|---|---|---|
| 1.0 | 31 Dec 2026 | Logical and physical D1/SQLite data design based on approved requirements and architecture; proposed schema, indexes, authorization, quotas, recovery and consistency protocols | Pending owner approval |

The two approved input documents remain unchanged. The architecture's pending feasibility and release gates remain in effect. SQL in this file is **reference schema design**, not an authorized implementation script or deployment instruction. The API Design Document is the next separate deliverable.

## 1. Executive summary

MySelf AI uses four proposed **Cloudflare D1 Free** database instances, with three schema families. The public database is intentionally separated from confidential data. The control database stores authoritative access policy, sessions, grant scopes, operation journals, capacity reservations and safe audit metadata. The active private vault stores encrypted originals, private/restricted knowledge, embeddings, owner memory and generated documents. A second identical vault slot enables a staged, validated restore without overwriting the active vault.

Original Aadhaar/PAN files are preserved as encrypted binary objects and retrieved only through a valid owner session. Neither the Public DB, external AI nor visitor conversation memory contains these files, sensitive extracted text, confidential vectors or owner conversations. An original-file download does not require AI inference.

Initial storage constraints remain **100 managed originals, 10,000,000 bytes (10 MB) per file, 250,000,000 bytes (250 MB) aggregate original content**. All capacities and database limits must later be validated with synthetic data under the no-paid-services rule. No always-on laptop is required for hosted database access; confidential OCR, embeddings and generation still depend on a currently active compatible device, as approved.

### 1.1 Database decisions introduced in this design

| ID | Decision | Reason |
|---|---|---|
| DB-A01 | Four D1 databases; shared Vault schema for A/B | Enforce separation of public data and allow safe staged restore with bounded storage. |
| DB-A02 | Control DB is authoritative for session/grant/current document and knowledge version, classification, identity lock and active vault generation | A private or restricted read cannot rely on an old index, a stale browser state or an AI decision. |
| DB-A03 | Public DB is authoritative for currently published public projection and its serving gate | Public Worker never reads CONTROL_DB or vault; a cross-store mutation closes affected serving paths before it can commit. |
| DB-A04 | Immutable encrypted objects and ordered 256 KiB chunks, each with a dedicated wrapped data key per object | Preserve exact original bytes and stay well below D1 row size; bound retry and transient work. |
| DB-A05 | Stable opaque resource ID plus immutable version ID, policy revision and vault generation | Block stale grants, old tabs, race conditions and restore resurrecting earlier access. |
| DB-A06 | Source-derived knowledge inherits source restrictions; curated safe facts and publication approvals are separate | Do not expose a private original or raw derived text by classifying another item as Public. |
| DB-A07 | Serialized cross-store policy mutations and durable operation/fencing journal; local atomic batches only | D1 operations across independent databases are not a single transaction. |
| DB-A08 | Capacity reservations for concurrent uploads, replacement, derivatives and generated outputs | Preserve exact product limits and actual physical headroom; no optimistic over-allocation. |
| DB-A09 | Persist owner conversations only; audit records are structured and redacted | Prevent public/restricted transcript storage or sensitive leakage in logs. |
| DB-A10 | Encrypted backup/restore to inactive vault, fresh generation, disabled grants/sessions/public projection on activation | Avoid destructive partial restore and reactivation of old credentials or sharing. |

These are proposed implementation-level refinements of the approved architecture, not new paid dependencies or scope reductions. The reference schema and exact limits must be reviewed before later implementation.

## 2. Design basis and documented D1 constraints

The approved architecture chooses D1 Free, not PostgreSQL, R2, a paid object store or a hosted vector database. Official D1 documentation describes SQLite-compatible data types, binary BLOB support, local foreign keys and transactional batches. The limits below are documentation findings only, not observed account or runtime behavior.

| Documented constraint | Database-design consequence |
|---|---|
| Up to 10 Free databases; 500 MB per Free database; 5 GB account storage [S01, S02] | Four instances, each below 500 MB; reserve space for indexes, overhead and restore. |
| 2,000,000 bytes maximum string/BLOB/row size; 100 bound parameters/query; 100 KB SQL statement [S01] | 262,144-byte plaintext chunks, bounded ciphertext and metadata; use parameter binding, page queries and small batches. |
| 5 million rows read/day and 100,000 rows written/day on Free; limits cause free queries to fail [S02] | Indexed lookups, bounded scans, admission ledgers, accounting for index writes and cleanup. |
| A D1 batch is transactional inside one D1 database [S03]; raw SQL transaction-control statements are not allowed through D1 binding [S04] | Use supported atomic statements or transactional batches; do not assume cross-DB atomicity or arbitrary open transactions. |
| D1 enforces foreign keys by default [S05]; STRICT tables recommended for type safety [S06] | Local FKs, explicit NULL rules, CHECK constraints and strong type contracts. No foreign keys across different databases. |
| Fresh primary reads available via Sessions API; replicas may be older [S07] | Use fresh primary policy/approval/state reads, disable read replication for v1 policy paths or prove equivalent freshness. |
| Free Workers CPU budget 10 ms/request [S08] | Small crypto/binary operations, no server-side OCR or LLM, benchmark chunk handling and queries. |
| D1 data at rest encrypted and transit protected [S09] | Provider encryption is supplementary; application-level authenticated encryption still required. |
| D1 Time Travel retains up to 7 days on Free [S10] | Logical deny on deletion; no claim of instant physical eradication from historical provider copies. Owner backup is separate. |

**Feasibility status:** still pending FG-02 (persistence), FG-06 (capacity), FG-07 (cost and resource admission), FG-08 (backup/restore) and FG-10 (real confidential data). No cloud credentials, trials or provisioning occurred in this design review.

## 3. Physical database topology

| DB | Proposed binding | Data permitted | Data prohibited | Planned physical soft budget |
|---|---|---|---|---:|
| Control DB | CONTROL_DB | Fixed owner ID, hashed sessions/grants, opaque resource policy/versions, operation and quota state, safe audit metadata | Original bytes, private OCR/chunks/vectors, raw secrets, private or visitor chat text | 30 MB |
| Public DB | PUBLIC_DB | Reviewed approved excerpts and public labels/topics/vectors, active declarations, aggregate quota state | Private/restricted source material, internal file identifiers/paths, owner memory, private token or identity, visitor transcripts | 30 MB |
| Vault A | VAULT_A | Encrypted originals and confidential metadata/knowledge/memory/output; active or standby generation | Public direct serving, credentials, raw session/link secrets | 400 MB |
| Vault B | VAULT_B | Same schema as Vault A; other slot for staged restore | Public direct serving, duplicate active authoritative state | 400 MB |
| **Total** | 4 instances | **3 schema families** | No usage-billed storage | **860 MB** |

Vault A and Vault B are not simultaneously active. CONTROL_DB maintains a single current slot and generation. Although both physical DBs use identical schemas, record IDs restored into a slot are bound to a fresh generation and fresh wrapping context. No private storage is directly bound to the public or restricted frontend Worker. The restricted entrypoint uses a narrowly scoped internal service. The Owner API may use an internal public-only request route for validated public topics; the Public Worker cannot invoke private operations.

```mermaid
flowchart TD
  PUB["Public Query Worker"] --> PDB["PUBLIC_DB<br/>Approved facts only"]
  OA["Owner API"] --> VS["Internal vault and policy service"]
  RA["Restricted API"] -->|"Grant-scoped calls"| VS
  VS --> CDB["CONTROL_DB<br/>Sessions, policy, quotas, journals"]
  VS --> VA["VAULT_A<br/>Encrypted private data"]
  VS --> VB["VAULT_B<br/>Inactive restore / rollback slot"]
  VS -->|"Approved publication and withdrawal only"| PDB
  CDB -. "Active generation + slot pointer" .-> VA
  CDB -. "Alternative slot pointer" .-> VB
```

The slot pointer is logical; no SQL join is implied across separate D1 instances.

## 4. Information classification and access policy

| Resource | Authoritative DB | Data state | Owner | Restricted visitor | Public visitor |
|---|---|---|---|---|---|
| Original Aadhaar/PAN / identity file | Control policy + active vault | Private identity-locked original | Exact authorized version | Never | Never |
| Other original file | Control policy + active vault | Private, Restricted or Public-candidate classification | Allowed | Exact eligible Restricted grant with download action | Never (even if associated fact public) |
| Private / Restricted knowledge | Control policy + vault | Source version and policy constraints | Allowed | Granted item/version and permitted action only | Never |
| Explicit approved public fact | Public DB projection | Only current active reviewed revision | Yes | Yes via public path | Public Q&A |
| Owner chats, summaries, generation | Active vault | Private | Yes | Never | Never |
| Grant/session, logs, quota | Control DB / public aggregate ledger | Sensitive security metadata | Owner-admin where appropriate | Only validation, no administrative read | No |
| Backup | Owner-custodied encrypted package | Owner-only | Yes | Never | Never |

### 4.1 Authorization invariants

1. The server determines the principal from a valid server-side session/grant, never from a client/model role. Anonymous access never reads CONTROL_DB or either vault.
2. CONTROL_DB policy tuple for a resource is `(generation_id, resource_id, current_version_id, policy_revision, classification, lifecycle, identity_locked)`. The resource kind and parent snapshot are additional conditions for derived knowledge. ACTIVE and exact matching generation/version/revision are required for retrieval. An owner may see safe management status for blocked/staged/quarantined records, but not automatically download unsafe content.
3. A Restricted grant captures exact resource/version/revision and allowed action. A grant is not a classification-wide permission. A parent/source restriction is not lifted by granting a child. A document's derived OCR is not automatically a separate shared knowledge resource. A granted document's explicitly permitted view can include only its own version-scoped eligible content; other knowledge dependencies must have their own scopes.
4. Identity lock is monotonic for a resource across replacements and restores. The system rejects attempts to clear it or create a grant for its original. Classification is Private for such data; newly ingested facts/files default Private. If identity kind cannot safely be established, keep Private/blocked pending owner review.
5. Owner-approved public material is a separate curated safe fact/excerpt with explicit approval and version, never the original file or private embedding. A separately curated fact may cite private provenance internally, but only its explicitly reviewed sanitized excerpt becomes public. Source change invalidates dependencies; no public projection is built automatically from raw private derivatives.
6. Session revocation, link expiry, grant revoke, source policy changes, deletion and restore are checked on fresh authoritative state at each action and again before response/chunk serving as applicable. If state cannot be confirmed, deny. Already-delivered bytes cannot be recalled.
7. Public Worker checks publication gate and active fact/topic versions when retrieving evidence, and immediately before returning answer. No private original download path exists in Public DB.
8. Neither the database nor encryption alone grants permission. Deterministic trusted service methods enforce these invariants, even for direct API requests. SQL constraints supplement—not replace—authorization.

## 5. Naming, type and key conventions

| Convention | Definition |
|---|---|
| Names | Lowercase snake_case. Instance names are proposals; bindings are conceptual. |
| IDs | Server-generated opaque high-entropy identifiers stored as TEXT. No sequential public resource IDs, identity numbers, filenames, token values or emails used as object identifiers. |
| Version and epoch | Immutable version IDs; INTEGER policy revision, auth epoch, fence and gate revision; new opaque vault generation on restore. |
| Time | INTEGER Unix epoch milliseconds (UTC). Daily resource buckets use ISO UTC date text. Server derives current time, not client. |
| Booleans | INTEGER constrained to 0 or 1. |
| Sizes | Integer decimal bytes for product quotas. 256 KiB = 262,144 bytes. Store counts and bytes exactly; no floating point capacity accounting. |
| Hashes/tokens | Store binary 32-byte keyed digest of high-entropy session/grant/idempotency secrets; raw secret never persisted or logged. Hash keys outside DB. |
| Binary | BLOB, not Base64 text; encryption fields store ciphertext/tag and nonce. Use supported binary binding and restrained result projections. |
| Encrypted metadata | Sensitive filename, document title, alias, sheet name, original digest, text, values and prompts are inside encrypted payload/manifest. Minimal structural policy flags remain plaintext within private DB boundary. |
| Data scope | Vault tables contain a single generation per instance; CONTROL_DB may retain old/staged policy generations. All same-store relationships use FKs; cross-store relationships verified by service. |
| Constraints | STRICT SQLite tables using INTEGER/TEXT/BLOB; NOT NULL, PK, UNIQUE, FK, CHECK. Cross-row, cross-DB, time, semantic and cryptographic rules require transactional/service checks. |
| Deletes | Restrict parent deletion until authorized controlled cleanup; bounded cascade allowed only for physically deleting an unreferenced sealed object or explicit child associations. Logical denies precede cleanup. |

A database ID is not a credential. Only provider bindings and narrowly scoped internal service calls access these SQL tables. No client connects directly to D1. SQL parameters must be bound; no generated/model-provided SQL execution.

## 6. Logical relationships and entity inventory

### 6.1 Control relationships

```mermaid
erDiagram
  OWNER_ACCOUNTS ||--o{ OWNER_SESSIONS : authenticates
  OWNER_ACCOUNTS ||--o{ RESTRICTED_GRANTS : issues
  RESTRICTED_GRANTS ||--o{ GRANT_SCOPES : authorizes
  RESTRICTED_GRANTS ||--o{ GRANT_SESSIONS : redeems
  RESOURCE_POLICIES ||--o{ GRANT_SCOPES : captures
  SYSTEM_STATE ||--o{ CAPACITY_LEDGERS : selects_generation
  OPERATIONS ||--o| STORAGE_RESERVATIONS : allocates
  CAPACITY_LEDGERS ||--o{ STORAGE_RESERVATIONS : reserves
  PUBLICATION_MAP ||--o{ PUBLICATION_DEPENDENCIES : depends_on
  RESOURCE_POLICIES ||--o{ PUBLICATION_DEPENDENCIES : guards
  OPERATIONS ||--o| BACKUP_JOBS : coordinates
```

### 6.2 Vault relationships (both slots)

```mermaid
erDiagram
  VAULT_SLOT ||--o{ SEALED_OBJECTS : owns_generation
  SEALED_OBJECTS ||--o{ SEALED_CHUNKS : contains
  DOCUMENTS ||--o{ DOCUMENT_VERSIONS : versions
  DOCUMENT_VERSIONS ||--|| SEALED_OBJECTS : original
  DOCUMENT_VERSIONS ||--o{ KNOWLEDGE_VERSIONS : may_source
  KNOWLEDGE_ITEMS ||--o{ KNOWLEDGE_VERSIONS : versions
  KNOWLEDGE_VERSIONS ||--o{ KNOWLEDGE_CHUNKS : chunks
  KNOWLEDGE_CHUNKS ||--o{ KNOWLEDGE_EMBEDDINGS : vectors
  EMBEDDING_MODELS ||--o{ KNOWLEDGE_EMBEDDINGS : model
  KNOWLEDGE_VERSIONS ||--o{ PUBLICATION_APPROVALS : reviewed
  CONVERSATION_THREADS ||--o{ CONVERSATION_MESSAGES : history
  CONVERSATION_THREADS ||--o{ MEMORY_ITEMS : derived_context
  CONVERSATION_MESSAGES ||--o{ MESSAGE_SOURCES : evidence
  GENERATION_DRAFTS ||--o{ GENERATED_ARTIFACTS : exports
  GENERATION_DRAFTS ||--o{ GENERATION_SOURCES : evidence
```

Each original and sensitive payload has its own unique sealed object; multiple entity types may reference different sealed objects for metadata, OCR text, vectors, messages and output. The diagram omits repetitive payload links for legibility. Source references crossing CONTROL_DB are validated in service, not SQL FKs.

### 6.3 Public relationships

```mermaid
erDiagram
  PUBLIC_GATE ||--o{ ACTIVE_FACTS : controls_serving
  PUBLIC_GATE ||--o{ ACTIVE_TOPICS : controls_serving
  FACT_VERSIONS ||--o| ACTIVE_FACTS : current_revision
  TOPIC_VERSIONS ||--o| ACTIVE_TOPICS : current_revision
  FACT_VERSIONS ||--o{ FACT_TOPICS : mapped
  TOPIC_VERSIONS ||--o{ FACT_TOPICS : mapped
  TOPIC_VERSIONS ||--o{ PUBLIC_TOPIC_VECTORS : approved_labels
  PUBLIC_MODELS ||--o{ PUBLIC_TOPIC_VECTORS : model
  DAILY_BUDGETS ||--o{ AI_RESERVATIONS : admits
```

### 6.4 Reference table catalog

| Schema family | Table | Purpose |
|---|---|---|
| Control | owner_accounts | Singleton fixed Firebase UID, enable flag and auth epoch |
| Control | owner_sessions | Hashed opaque sessions, timeouts and revocations |
| Control | login_buckets | Short-lived hashed throttle counters without raw IP/credential |
| Control | system_state | Authoritative active slot/generation, mode and mutation fence |
| Control | operations | Durable idempotency, phase and reconciliation journal |
| Control | resource_policies | Authoritative current resource version, visibility, lock and parent snapshot |
| Control | restricted_grants | Expiring hashed grant header |
| Control | grant_scopes | Explicit resource/version/revision/action grant permission |
| Control | grant_sessions | Short-lived hashed redemption session |
| Control | capacity_ledgers | Per-slot-generation logical committed and reserved usage |
| Control | storage_reservations | Pending upload/replacement/derivative/generated reservations |
| Control | publication_map | Opaque mapping from private approval to public projection version |
| Control | publication_dependencies | Source/version/revision invalidation links |
| Control | audit_events | Minimal, structured owner-accessible event metadata |
| Control | owner_usage_daily | Owner workload metric buckets; not external provider billing truth |
| Control | backup_jobs | Export/restore operation metadata (never recovery secret) |
| Vault A/B | vault_slot | Physical slot, generation, state and local write fence |
| Vault A/B | sealed_objects | Encrypted object manifest contract and wrapped data key metadata |
| Vault A/B | sealed_chunks | Authenticated ciphertext and bounded chunk order |
| Vault A/B | documents | Stable original resource identity |
| Vault A/B | document_versions | Immutable original version and encrypted metadata, local state |
| Vault A/B | knowledge_items | Stable fact/derivative identity |
| Vault A/B | knowledge_versions | Versioned encrypted text and source provenance |
| Vault A/B | knowledge_chunks | Encrypted RAG chunks with ordered labels stored sealed |
| Vault A/B | embedding_models | Approved pinned local model metadata |
| Vault A/B | knowledge_embeddings | Model-specific encrypted vectors |
| Vault A/B | processing_jobs | OCR/indexing progress and bounded retry state |
| Vault A/B | publication_approvals | Versioned explicit approval of one sealed safe excerpt package |
| Vault A/B | conversation_threads | Private owner thread and deletion state |
| Vault A/B | conversation_messages | Encrypted owner/assistant messages in sequence |
| Vault A/B | message_sources | Private opaque evidence dependencies |
| Vault A/B | memory_items | Encrypted thread-scoped bounded derived memory |
| Vault A/B | generation_drafts | Private reviewed draft and generation kind |
| Vault A/B | generation_sources | Evidence dependencies of a reviewed/generated draft |
| Vault A/B | generated_artifacts | Private downloadable generated file records |
| Public | public_gate | Serving pause/fence and publication epoch |
| Public | topic_versions | Reviewed safe topic label/canonical question revision |
| Public | active_topics | Current topic pointer for serving |
| Public | public_models | Pinned model metadata for approved topic vectors |
| Public | public_topic_vectors | Non-confidential vectors of approved public topic labels |
| Public | fact_versions | Reviewed public excerpt with safe source label and opaque revision |
| Public | active_facts | Current public fact pointer |
| Public | fact_topics | Revision-specific fact-topic association |
| Public | daily_budgets | UTC rate/admission buckets with no visitor content |
| Public | ai_reservations | Per-call bounded short-lived reservation/reconciliation, no prompt |

Three schema families define 45 logical application tables (16 Control + 19 Vault + 10 Public). Vault schema is duplicated physically; the installed table count would therefore be 64 application table instances across four databases, excluding provider migration bookkeeping. These counts refer to the proposed reference schema, not deployed tables.

## 7. Physical schema design — CONTROL_DB

The following DDL is a review specification. IDs, timestamps, defaults for operational state and initial generation/account settings are inserted only by a future separately authorized bootstrap. In particular, a fresh environment starts Locked/Paused until policy checks pass; it does not create an owner account or enable public AI from this document.

### 7.1 Fixed owner, sessions, login admission

No password column. Firebase is the authoritative password verifier; the single allowed UID is confirmed at future setup and application authorization. Owner session digest is a 32-byte keyed hash, not the cookie value. A token regenerated or revoked cannot be used to regain access. No raw IP stored in login buckets.

```sql
-- DESIGN ONLY: CONTROL_DB, part 1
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
```

Session validity: owner enabled, correct configured UID during issuance, digest matches, token/key version supported, matching current auth_epoch, revoked_at IS NULL and server_now earlier than idle/absolute expiry. Idle refresh may be coalesced only if it never extends beyond absolute expiry; writes bounded. Existing logged-in owner session is sufficient for sensitive original download; no imposed MFA/extra password prompt. Password change, admin recovery, restore and revocation invalidate app sessions as specified. Provider signup restriction is a still-pending validation gate, not a database promise.

### 7.2 Authoritative state, mutation fence and operations

```sql
-- DESIGN ONLY: CONTROL_DB, part 2
CREATE TABLE operations (
  operation_id TEXT PRIMARY KEY NOT NULL,
  operation_kind TEXT NOT NULL CHECK (operation_kind IN (
    'UPLOAD','REPLACE','DERIVATIVE','MEMORY','GENERATE',
    'PUBLISH','WITHDRAW','RECLASSIFY','DELETE','GRANT_CHANGE',
    'BACKUP_EXPORT','RESTORE','ROTATE_KEY','CLEANUP','OTHER_OWNER_WRITE'
  )),
  idempotency_digest BLOB NOT NULL UNIQUE
    CHECK (length(idempotency_digest) = 32),
  request_fingerprint BLOB NOT NULL CHECK (length(request_fingerprint) = 32),
  expected_generation_id TEXT NOT NULL,
  target_resource_id TEXT,
  expected_version_id TEXT,
  expected_policy_revision INTEGER CHECK (expected_policy_revision >= 1),
  status TEXT NOT NULL CHECK (status IN (
    'PENDING','RUNNING','RECONCILE','DONE','FAILED','CANCELLED'
  )),
  -- Numeric monotonically advanced protocol step; operation-kind-specific.
  phase_no INTEGER NOT NULL DEFAULT 0 CHECK (phase_no >= 0),
  fence INTEGER CHECK (fence >= 1),
  safe_error_code TEXT CHECK (length(safe_error_code) <= 48),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL CHECK (updated_at >= created_at),
  finished_at INTEGER CHECK (finished_at IS NULL OR finished_at >= created_at)
) STRICT;
CREATE INDEX operations_reconcile ON operations(status, updated_at);
CREATE INDEX operations_resource ON operations(target_resource_id, status);

CREATE TABLE system_state (
  singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
  active_slot TEXT NOT NULL CHECK (active_slot IN ('A','B')),
  active_generation_id TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('LOCKED','NORMAL','RESTORING')),
  policy_epoch INTEGER NOT NULL CHECK (policy_epoch >= 1),
  mutation_fence INTEGER NOT NULL CHECK (mutation_fence >= 0),
  lock_operation_id TEXT UNIQUE REFERENCES operations(operation_id),
  lock_acquired_at INTEGER,
  schema_revision INTEGER NOT NULL CHECK (schema_revision >= 1),
  updated_at INTEGER NOT NULL,
  CHECK (
    (lock_operation_id IS NULL AND lock_acquired_at IS NULL) OR
    (lock_operation_id IS NOT NULL AND lock_acquired_at IS NOT NULL)
  )
) STRICT;
```

Lock semantics: structural policy mutations, publish/unpublish, replacement finalization, restore and other cross-store writes claim the single control mutation lock with a conditional update and incrementing fence. Lock cannot expire into an unlocked state automatically after an ambiguous partial operation. Recovery obtains a higher fence, reconciles all participant stores with denial in place, then releases lock. Ordinary owner writes are serialized for their committed-state transition; uploads may stage concurrently if separately reserved. No stale request may commit authoritative state after newer fence/generation. Operation fingerprint is a domain-separated HMAC of canonical request identity/parameters, never raw content. Same idempotency key + same fingerprint resumes/returns known result; mismatch conflicts.

### 7.3 Authoritative resource policies

```sql
-- DESIGN ONLY: CONTROL_DB, part 3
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
```

The control pointer identifies the exact immutable version in the active vault; the vault does not hold an independently authoritative current version pointer. Parent guard service checks require a DOCUMENT parent, current parent version and policy revision, applicable classification/identity rules, and live status. Lifecycle ACTIVE plus positive original_bytes required for a usable original; pending/deleted rows may have zero bytes. Identity lock cannot transition from 1 to 0 even when a document is replaced/restored under the same logical ID. These cross-row/monotonic checks are enforced in trusted mutation logic, not by the static CHECK alone. Authority class is stored in one place: no editable duplicate classification in the vault.

### 7.4 Restricted grants, exact scopes and redemption sessions

```sql
-- DESIGN ONLY: CONTROL_DB, part 4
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
```

Grant creation inserts an eligible grant header and at least one exact scope together in a local transaction. Never store raw link secret or raw derived session token. Active grant requires matching current generation, status ACTIVE, no revocation, and current time before expiry. Grant session expiry cannot exceed parent expiry; evaluate it at every use. Scope version/revision is captured, not a mutable FK to the current version field; old scope must naturally fail after policy change, not auto-update. DOCUMENT permits original download only if Restricted and not locked; KNOWLEDGE permits VIEW_CONTENT only. Enforce kind/action in service. Proposed link expiry default 24 hours, max 7 days; only owner may revoke. No expiry value means reject, not unlimited sharing.

### 7.5 Capacity reservations and accounting

```sql
-- DESIGN ONLY: CONTROL_DB, part 5
CREATE TABLE capacity_ledgers (
  generation_id TEXT PRIMARY KEY NOT NULL,
  slot TEXT NOT NULL CHECK (slot IN ('A','B')),
  state TEXT NOT NULL CHECK (state IN ('OPEN','FROZEN','RECONCILE','RETIRED')),
  originals_count INTEGER NOT NULL DEFAULT 0 CHECK (originals_count >= 0),
  original_bytes INTEGER NOT NULL DEFAULT 0 CHECK (original_bytes >= 0),
  reserved_original_count INTEGER NOT NULL DEFAULT 0 CHECK (reserved_original_count >= 0),
  reserved_original_delta INTEGER NOT NULL DEFAULT 0 CHECK (reserved_original_delta >= 0),
  derived_bytes INTEGER NOT NULL DEFAULT 0 CHECK (derived_bytes >= 0),
  reserved_derived_bytes INTEGER NOT NULL DEFAULT 0 CHECK (reserved_derived_bytes >= 0),
  generated_bytes INTEGER NOT NULL DEFAULT 0 CHECK (generated_bytes >= 0),
  reserved_generated_bytes INTEGER NOT NULL DEFAULT 0 CHECK (reserved_generated_bytes >= 0),
  staging_reserved_bytes INTEGER NOT NULL DEFAULT 0 CHECK (staging_reserved_bytes >= 0),
  physical_observed_bytes INTEGER NOT NULL DEFAULT 0 CHECK (physical_observed_bytes >= 0),
  physical_observed_at INTEGER,
  updated_at INTEGER NOT NULL,
  CHECK (originals_count + reserved_original_count <= 100),
  CHECK (original_bytes + reserved_original_delta <= 250000000),
  CHECK (derived_bytes + reserved_derived_bytes <= 40000000),
  CHECK (generated_bytes + reserved_generated_bytes <= 30000000),
  CHECK (staging_reserved_bytes <= 25000000)
) STRICT;

CREATE TABLE storage_reservations (
  reservation_id TEXT PRIMARY KEY NOT NULL,
  operation_id TEXT NOT NULL UNIQUE REFERENCES operations(operation_id),
  generation_id TEXT NOT NULL REFERENCES capacity_ledgers(generation_id),
  target_resource_id TEXT NOT NULL,
  target_version_id TEXT NOT NULL,
  category TEXT NOT NULL CHECK (category IN (
    'ORIGINAL_NEW','ORIGINAL_REPLACE','DERIVATIVE','MEMORY','GENERATED'
  )),
  status TEXT NOT NULL CHECK (status IN (
    'RESERVED','STAGING','COMMITTING','COMMITTED','CLEANUP','RELEASED'
  )),
  expected_plain_bytes INTEGER NOT NULL CHECK (expected_plain_bytes > 0),
  old_original_bytes INTEGER NOT NULL DEFAULT 0 CHECK (old_original_bytes BETWEEN 0 AND 10000000),
  hold_original_count INTEGER NOT NULL DEFAULT 0 CHECK (hold_original_count IN (0,1)),
  hold_original_delta INTEGER NOT NULL DEFAULT 0 CHECK (hold_original_delta >= 0),
  hold_derived_bytes INTEGER NOT NULL DEFAULT 0 CHECK (hold_derived_bytes >= 0),
  hold_generated_bytes INTEGER NOT NULL DEFAULT 0 CHECK (hold_generated_bytes >= 0),
  hold_staging_bytes INTEGER NOT NULL CHECK (hold_staging_bytes > 0),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK (expires_at > created_at),
  updated_at INTEGER NOT NULL CHECK (updated_at >= created_at),
  CHECK (category NOT IN ('ORIGINAL_NEW','ORIGINAL_REPLACE')
         OR expected_plain_bytes <= 10000000),
  CHECK (
    (category = 'ORIGINAL_NEW' AND old_original_bytes = 0
      AND hold_original_count = 1 AND hold_original_delta = expected_plain_bytes
      AND hold_derived_bytes = 0 AND hold_generated_bytes = 0) OR
    (category = 'ORIGINAL_REPLACE' AND old_original_bytes > 0
      AND hold_original_count = 0
      AND hold_original_delta = max(expected_plain_bytes - old_original_bytes, 0)
      AND hold_derived_bytes = 0 AND hold_generated_bytes = 0) OR
    (category IN ('DERIVATIVE','MEMORY') AND old_original_bytes = 0
      AND hold_original_count = 0 AND hold_original_delta = 0
      AND hold_derived_bytes = expected_plain_bytes AND hold_generated_bytes = 0) OR
    (category = 'GENERATED' AND old_original_bytes = 0
      AND hold_original_count = 0 AND hold_original_delta = 0
      AND hold_derived_bytes = 0 AND hold_generated_bytes = expected_plain_bytes)
  )
) STRICT;
CREATE UNIQUE INDEX one_open_original_reservation
  ON storage_reservations(generation_id, target_resource_id)
  WHERE category IN ('ORIGINAL_NEW','ORIGINAL_REPLACE')
    AND status IN ('RESERVED','STAGING','COMMITTING','CLEANUP');
CREATE INDEX reservations_expiry
  ON storage_reservations(status, expires_at);
CREATE INDEX reservations_generation
  ON storage_reservations(generation_id, status);
```

The 40 MB derived/memory metadata and 30 MB generated caps and 25 MB staging envelope are proposed resource subdivisions from the architecture. Account actual encrypted metadata, manifests, vectors, record overhead and all committed objects. Original count/bytes count the current managed original only. Retired versions/staging/cleanup bytes must count against physical occupancy until cleaned. Metadata growth consumes the derived/memory budget and requires separate reservation where relevant; multi-object mutations use distinct linked operation records or a grouped journal before commit. If physical usage estimate/observation is stale or uncertain, close admission and reconcile—not merely reject after the provider fills. See §11.

### 7.6 Publication mapping and dependency graph

```sql
-- DESIGN ONLY: CONTROL_DB, part 6
CREATE TABLE publication_map (
  publication_id TEXT NOT NULL,
  public_revision_id TEXT NOT NULL,
  generation_id TEXT NOT NULL,
  source_resource_id TEXT NOT NULL,
  source_version_id TEXT NOT NULL,
  source_policy_revision INTEGER NOT NULL CHECK (source_policy_revision >= 1),
  approval_id TEXT NOT NULL UNIQUE,
  operation_id TEXT NOT NULL REFERENCES operations(operation_id),
  status TEXT NOT NULL CHECK (status IN ('PENDING','ACTIVE','WITHDRAWING','WITHDRAWN','FAILED')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL CHECK (updated_at >= created_at),
  PRIMARY KEY (publication_id, public_revision_id),
  FOREIGN KEY (generation_id, source_resource_id)
    REFERENCES resource_policies(generation_id, resource_id)
) STRICT;
CREATE UNIQUE INDEX one_active_public_revision
  ON publication_map(publication_id) WHERE status = 'ACTIVE';
CREATE INDEX publication_by_source
  ON publication_map(generation_id, source_resource_id, status);

CREATE TABLE publication_dependencies (
  publication_id TEXT NOT NULL,
  public_revision_id TEXT NOT NULL,
  generation_id TEXT NOT NULL,
  dependency_resource_id TEXT NOT NULL,
  dependency_version_id TEXT NOT NULL,
  dependency_policy_revision INTEGER NOT NULL CHECK (dependency_policy_revision >= 1),
  PRIMARY KEY (publication_id, public_revision_id, dependency_resource_id),
  FOREIGN KEY (publication_id, public_revision_id)
    REFERENCES publication_map(publication_id, public_revision_id),
  FOREIGN KEY (generation_id, dependency_resource_id)
    REFERENCES resource_policies(generation_id, resource_id)
) STRICT;
CREATE INDEX publication_dependencies_source
  ON publication_dependencies(generation_id, dependency_resource_id);
```

Approval id and source version are cross-store references to verified active vault records. Publication dependencies include curated-source provenance where it exists; map is private, never copied into Public DB. A parent dependency is for invalidation, not access permission. Public IDs and public revisions are fresh opaque projection-specific identities, not original document identifiers. Cross-store mismatched generation or missing dependency causes pause/deny and reconciliation.

### 7.7 Safe audit, owner workload and backup job records

```sql
-- DESIGN ONLY: CONTROL_DB, part 7
CREATE TABLE audit_events (
  event_id TEXT PRIMARY KEY NOT NULL,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'LOGIN','LOGOUT','SESSION_REVOKE','PASSWORD_CHANGE','RECOVERY',
    'UPLOAD','PROCESS','DOWNLOAD','CLASSIFY','PUBLISH','WITHDRAW',
    'GRANT_CREATE','GRANT_REVOKE','DELETE','GENERATE','MEMORY_DELETE',
    'BACKUP_EXPORT','RESTORE','QUOTA','POLICY_DENY','RECONCILE','KEY_ROTATE'
  )),
  actor_kind TEXT NOT NULL CHECK (actor_kind IN ('OWNER','RESTRICTED','SYSTEM','UNAUTHENTICATED')),
  result_code TEXT NOT NULL CHECK (result_code IN ('ALLOW','DENY','SUCCESS','FAILED','BLOCKED','STARTED')),
  resource_ref TEXT,
  operation_ref TEXT,
  safe_error_code TEXT CHECK (length(safe_error_code) <= 48),
  occurred_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK (expires_at > occurred_at)
) STRICT;
CREATE INDEX audit_by_time ON audit_events(occurred_at DESC);
CREATE INDEX audit_by_type ON audit_events(event_type, occurred_at DESC);
CREATE INDEX audit_expiry ON audit_events(expires_at);

CREATE TABLE owner_usage_daily (
  utc_day TEXT NOT NULL CHECK (length(utc_day) = 10),
  metric TEXT NOT NULL CHECK (metric IN (
    'OWNER_REQUESTS','UPLOAD_BYTES','DOWNLOAD_BYTES',
    'PROCESS_JOBS','D1_ROWS_READ_ESTIMATE','D1_ROWS_WRITTEN_ESTIMATE'
  )),
  amount INTEGER NOT NULL CHECK (amount >= 0),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (utc_day, metric)
) STRICT;

CREATE TABLE backup_jobs (
  backup_job_id TEXT PRIMARY KEY NOT NULL,
  operation_id TEXT NOT NULL UNIQUE REFERENCES operations(operation_id),
  job_kind TEXT NOT NULL CHECK (job_kind IN ('EXPORT','RESTORE')),
  source_generation_id TEXT NOT NULL,
  target_generation_id TEXT,
  target_slot TEXT CHECK (target_slot IN ('A','B')),
  format_revision INTEGER NOT NULL CHECK (format_revision >= 1),
  status TEXT NOT NULL CHECK (status IN (
    'PENDING','STREAMING','STAGING','VALIDATING','REVIEW','ACTIVATING',
    'SUCCEEDED','FAILED','CANCELLED','RECONCILE'
  )),
  expected_bytes INTEGER CHECK (expected_bytes >= 0),
  processed_bytes INTEGER NOT NULL DEFAULT 0 CHECK (processed_bytes >= 0),
  safe_error_code TEXT CHECK (length(safe_error_code) <= 48),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL CHECK (updated_at >= created_at),
  CHECK (
    (job_kind = 'EXPORT' AND target_generation_id IS NULL AND target_slot IS NULL) OR
    (job_kind = 'RESTORE' AND target_generation_id IS NOT NULL AND target_slot IS NOT NULL
      AND target_generation_id <> source_generation_id)
  )
) STRICT;
CREATE INDEX backup_jobs_status ON backup_jobs(status, updated_at);
```

Event references are optional opaque IDs and contain no filename, document contents, raw IP, link or prompt. Safe error codes are a reviewed bounded enum at application layer; no arbitrary text despite database length constraint. Unauthenticated access events minimal/aggregated where possible and never include visitor text. Owner workload metrics are estimates/observations distinct from provider billing truth. Backup records contain only operational progress, no encrypted package uploaded permanently, no recovery password/key or raw digest of sensitive content.

## 8. Physical schema design — VAULT_A and VAULT_B

The following identical schema applies once per slot. Each instance has exactly one slot state record, and no vault data becomes authoritative until CONTROL_DB selects its generation and opens service. Initial state EMPTY; an inactive slot is inaccessible through owner or restricted reads. All sealed payloads belong to that slot's generation.

### 8.1 Slot state and shared encrypted object storage

```sql
-- DESIGN ONLY: each VAULT slot, part 1
CREATE TABLE vault_slot (
  singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
  slot TEXT NOT NULL CHECK (slot IN ('A','B')),
  generation_id TEXT UNIQUE,
  state TEXT NOT NULL CHECK (state IN ('EMPTY','STAGING','READY','ACTIVE','FROZEN','RETIRED')),
  write_fence INTEGER NOT NULL CHECK (write_fence >= 0),
  schema_revision INTEGER NOT NULL CHECK (schema_revision >= 1),
  updated_at INTEGER NOT NULL,
  CHECK ((state = 'EMPTY' AND generation_id IS NULL) OR
         (state <> 'EMPTY' AND generation_id IS NOT NULL))
) STRICT;

CREATE TABLE sealed_objects (
  object_id TEXT PRIMARY KEY NOT NULL,
  generation_id TEXT NOT NULL REFERENCES vault_slot(generation_id),
  payload_kind TEXT NOT NULL CHECK (payload_kind IN (
    'ORIGINAL','DOCUMENT_META','KNOWLEDGE_TEXT','KNOWLEDGE_CHUNK',
    'EMBEDDING','APPROVAL_PACKAGE','THREAD_TITLE','MESSAGE_TEXT',
    'MEMORY_TEXT','GENERATION_DRAFT','GENERATED_FILE'
  )),
  state TEXT NOT NULL CHECK (state IN ('STAGED','READY','BLOCKED','RETIRED')),
  -- Length excludes encrypted manifest row and encryption overhead.
  plain_bytes INTEGER NOT NULL CHECK (plain_bytes BETWEEN 1 AND 10000000),
  expected_chunks INTEGER NOT NULL CHECK (
    expected_chunks BETWEEN 1 AND 39 AND
    expected_chunks = ((plain_bytes + 262143) / 262144)
  ),
  reservation_ref TEXT NOT NULL,
  kek_version INTEGER NOT NULL CHECK (kek_version >= 1),
  wrap_nonce BLOB NOT NULL CHECK (length(wrap_nonce) = 12),
  wrapped_dek BLOB NOT NULL CHECK (length(wrapped_dek) = 48),
  crypto_spec_version INTEGER NOT NULL CHECK (crypto_spec_version >= 1),
  aad_spec_version INTEGER NOT NULL CHECK (aad_spec_version >= 1),
  created_at INTEGER NOT NULL,
  committed_at INTEGER CHECK (committed_at IS NULL OR committed_at >= created_at),
  UNIQUE (generation_id, kek_version, wrap_nonce),
  CHECK (state <> 'READY' OR committed_at IS NOT NULL)
) STRICT;
CREATE INDEX sealed_objects_state ON sealed_objects(state, created_at);
CREATE INDEX sealed_objects_reservation ON sealed_objects(reservation_ref);

CREATE TABLE sealed_chunks (
  object_id TEXT NOT NULL REFERENCES sealed_objects(object_id) ON DELETE CASCADE,
  -- -1 is the authenticated encrypted manifest, excluded from plain_bytes.
  chunk_no INTEGER NOT NULL CHECK (chunk_no BETWEEN -1 AND 38),
  plain_bytes INTEGER NOT NULL CHECK (plain_bytes BETWEEN 1 AND 262144),
  nonce BLOB NOT NULL CHECK (length(nonce) = 12),
  ciphertext_and_tag BLOB NOT NULL
    CHECK (length(ciphertext_and_tag) = plain_bytes + 16),
  -- Domain-separated key-bound commitment to authenticated plaintext chunk.
  chunk_mac BLOB NOT NULL CHECK (length(chunk_mac) = 32),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (object_id, chunk_no),
  UNIQUE (object_id, nonce),
  CHECK (chunk_no <> -1 OR plain_bytes <= 8192)
) STRICT;
```

**Object contract.** A sealed object represents an immutable binary or structured payload, not a publicly addressable file. Each object receives a fresh random 256-bit DEK, wrapped under a generation/slot/domain-separated wrapping key derived from the versioned runtime key using a vetted KDF; no raw DEK or master key persists. Reference wrap format: AES-256-GCM with 12-byte nonce and 16-byte tag on 32-byte data key (48-byte wrapped value). All data chunks and manifest share the object encryption key with unique nonces enforced across `sealed_chunks`; generate fresh random nonces and reject collision. Derive a separate MAC key/domain; authenticated associated data binds crypto spec, vault generation, object ID/type, chunk index/length and ordering context, using unambiguous canonical encoding. Wrap AAD binds generation/slot/object/crypto version. Keys remain in trusted service secrets, never PUBLIC_DB, backups as plaintext, logs or clients as reusable runtime credentials.

Manifest at chunk -1 (encrypted) records exact total bytes, chunk count/order, server-verified ordered chunk commitment, expected original SHA-256, format type and any sanitized integrity metadata needed. Original filename/type label lives in sealed metadata/manifest. `plain_bytes` total excludes manifest. Service verifies ordinals 0..expected_chunks-1, expected full-size nonfinal chunks, remainder final chunk, exact sum, authenticated manifest and version-specific commitment; only then state READY with committed timestamp. Whole-file SHA-256 must be verified end-to-end on synthetic fixtures. A browser-supplied hash by itself is not an integrity check; server verifies each actual plaintext chunk and ordered authenticated commitment, and a bounded independent byte/digest validation strategy must pass FG-06 before accepting originals. If server-side digest validation cannot fit free CPU, keep file staged/block finalization rather than accepting unverified bytes. Identical retry must verify same protected data and existing index; conflicting retry denied. Never re-encrypt new content under an already-used nonce. For owner download, authorize current version before each request, verify AEAD and manifest and verify full digest before presenting completed original.

Object-kind references, uniqueness of ownership, exact source scope, object READY state and cross-row byte totals are service invariants. Payloads are not polymorphically exposed to clients: internal actions resolve a typed entity then authorize and resolve its named associated object. Use raw binary binding; do not return ciphertext byte-array JSON for huge results unless benchmark proves safe. Object chunking does not guarantee 10 ms CPU; benchmark.

### 8.2 Documents and immutable versions

```sql
-- DESIGN ONLY: each VAULT slot, part 2
CREATE TABLE documents (
  document_id TEXT PRIMARY KEY NOT NULL,
  created_at INTEGER NOT NULL,
  local_state TEXT NOT NULL CHECK (local_state IN ('STAGED','READY','BLOCKED','RETIRED'))
) STRICT;

CREATE TABLE document_versions (
  version_id TEXT PRIMARY KEY NOT NULL,
  document_id TEXT NOT NULL REFERENCES documents(document_id),
  version_no INTEGER NOT NULL CHECK (version_no >= 1),
  original_object_id TEXT NOT NULL UNIQUE REFERENCES sealed_objects(object_id),
  metadata_object_id TEXT NOT NULL UNIQUE REFERENCES sealed_objects(object_id),
  file_family TEXT NOT NULL CHECK (file_family IN ('PDF','JPEG','PNG','DOCX','XLSX','TXT')),
  original_bytes INTEGER NOT NULL CHECK (original_bytes BETWEEN 1 AND 10000000),
  local_state TEXT NOT NULL CHECK (local_state IN (
    'STAGED','READY','QUARANTINED','BLOCKED','RETIRED'
  )),
  created_at INTEGER NOT NULL,
  committed_at INTEGER CHECK (committed_at IS NULL OR committed_at >= created_at),
  UNIQUE (document_id, version_no),
  CHECK (original_object_id <> metadata_object_id),
  CHECK (local_state <> 'READY' OR committed_at IS NOT NULL)
) STRICT;
CREATE INDEX document_versions_state
  ON document_versions(document_id, local_state, version_no DESC);
```

Resource ID = document_id in CONTROL_DB. Metadata sealed payload contains owner-visible name, aliases, tags, date and other entered labels; no Aadhaar/PAN number or filename indexed in plaintext. File family is a coarse structural category only, not exact document label. Use owner-authorized bounded metadata fetch/decrypt and browser search for 100 originals; do not build plaintext search index of confidential labels. Current pointer in CONTROL_DB chooses version_id. Original + metadata objects must be READY and correctly typed, size validated, current generation valid. Local READY alone is not authorization. Replacement creates new immutable version and fresh objects; prior version never silently reused for a new request.

### 8.3 Knowledge facts, chunks and model versions

```sql
-- DESIGN ONLY: each VAULT slot, part 3
CREATE TABLE knowledge_items (
  knowledge_id TEXT PRIMARY KEY NOT NULL,
  item_kind TEXT NOT NULL CHECK (item_kind IN ('MANUAL','EXTRACTED','CURATED')),
  created_at INTEGER NOT NULL,
  local_state TEXT NOT NULL CHECK (local_state IN ('STAGED','READY','BLOCKED','RETIRED'))
) STRICT;

CREATE TABLE knowledge_versions (
  knowledge_version_id TEXT PRIMARY KEY NOT NULL,
  knowledge_id TEXT NOT NULL REFERENCES knowledge_items(knowledge_id),
  version_no INTEGER NOT NULL CHECK (version_no >= 1),
  source_document_version_id TEXT REFERENCES document_versions(version_id),
  text_object_id TEXT NOT NULL UNIQUE REFERENCES sealed_objects(object_id),
  language_code TEXT NOT NULL CHECK (language_code IN ('en','te','mixed','unknown')),
  local_state TEXT NOT NULL CHECK (local_state IN ('STAGED','READY','BLOCKED','RETIRED')),
  created_at INTEGER NOT NULL,
  UNIQUE (knowledge_id, version_no)
) STRICT;
CREATE INDEX knowledge_versions_source ON knowledge_versions(source_document_version_id);
CREATE INDEX knowledge_versions_status ON knowledge_versions(knowledge_id, local_state, version_no);

CREATE TABLE knowledge_chunks (
  knowledge_chunk_id TEXT PRIMARY KEY NOT NULL,
  knowledge_version_id TEXT NOT NULL REFERENCES knowledge_versions(knowledge_version_id),
  ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
  chunk_object_id TEXT NOT NULL UNIQUE REFERENCES sealed_objects(object_id),
  created_at INTEGER NOT NULL,
  UNIQUE (knowledge_version_id, ordinal)
) STRICT;

CREATE TABLE embedding_models (
  model_spec_id TEXT PRIMARY KEY NOT NULL,
  runtime_family TEXT NOT NULL,
  model_locator TEXT NOT NULL,
  pinned_revision TEXT NOT NULL,
  weights_sha256 BLOB NOT NULL CHECK (length(weights_sha256) = 32),
  dimensions INTEGER NOT NULL CHECK (dimensions BETWEEN 1 AND 2048),
  vector_type TEXT NOT NULL CHECK (vector_type = 'F32LE'),
  distance_metric TEXT NOT NULL CHECK (distance_metric IN ('COSINE','DOT')),
  normalized INTEGER NOT NULL CHECK (normalized IN (0,1)),
  status TEXT NOT NULL CHECK (status IN ('CANDIDATE','APPROVED','RETIRED')),
  UNIQUE (model_locator, pinned_revision, dimensions, distance_metric, normalized)
) STRICT;

CREATE TABLE knowledge_embeddings (
  knowledge_chunk_id TEXT NOT NULL REFERENCES knowledge_chunks(knowledge_chunk_id),
  model_spec_id TEXT NOT NULL REFERENCES embedding_models(model_spec_id),
  vector_object_id TEXT NOT NULL UNIQUE REFERENCES sealed_objects(object_id),
  created_at INTEGER NOT NULL,
  PRIMARY KEY (knowledge_chunk_id, model_spec_id)
) STRICT;
CREATE INDEX embeddings_model ON knowledge_embeddings(model_spec_id);
```

Knowledge_item stable ID maps to CONTROL_DB resource policy; versions immutable. EXTRACTED items must have source document version, matching current parent guard; source may be NULL for a MANUAL/CURATED item. A curated item with internal source provenance is still an owner-reviewed independent sanitized fact, not a permission to expose that original. Reviewable sealed text can include manual fact or extracted text, and source locator (page/sheet/row) resides in sealed chunk payload. Exact allowed model revision and vector dimensions chosen after device/licensing tests; 2,048 maximum dimension and little-endian float32 are proposed bounds, not a selected model specification. Validate vector bytes dimension×4, finite values, normalization and matching model spec. Private/restricted embedding payload is encrypted; semantic ranking runs in authorized browser with bounded top-k (architecture proposed 5). No SQL plaintext vector extension or paid hosted vector DB. Reindex using distinct model version; old vectors excluded until replacement ready, then safely remove. Private source updates and deletion invalidate child guard and embeddings regardless of local stale index.

### 8.4 Processing and publication approvals

```sql
-- DESIGN ONLY: each VAULT slot, part 4
CREATE TABLE processing_jobs (
  job_id TEXT PRIMARY KEY NOT NULL,
  job_kind TEXT NOT NULL CHECK (job_kind IN ('EXTRACT_OCR','CHUNK_EMBED','REINDEX')),
  document_version_id TEXT REFERENCES document_versions(version_id),
  knowledge_version_id TEXT REFERENCES knowledge_versions(knowledge_version_id),
  operation_ref TEXT,
  status TEXT NOT NULL CHECK (status IN (
    'PENDING','PROCESSING','REVIEW_REQUIRED','READY','FAILED','BLOCKED','CANCELLED'
  )),
  attempt_no INTEGER NOT NULL DEFAULT 0 CHECK (attempt_no >= 0),
  progress_units INTEGER NOT NULL DEFAULT 0 CHECK (progress_units >= 0),
  total_units INTEGER CHECK (total_units >= progress_units),
  safe_error_code TEXT CHECK (length(safe_error_code) <= 48),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL CHECK (updated_at >= created_at),
  CHECK ((document_version_id IS NOT NULL AND knowledge_version_id IS NULL) OR
         (document_version_id IS NULL AND knowledge_version_id IS NOT NULL))
) STRICT;
CREATE INDEX processing_jobs_pending ON processing_jobs(status, updated_at);
CREATE INDEX processing_jobs_document ON processing_jobs(document_version_id, status);
CREATE INDEX processing_jobs_knowledge ON processing_jobs(knowledge_version_id, status);

CREATE TABLE publication_approvals (
  approval_id TEXT PRIMARY KEY NOT NULL,
  knowledge_version_id TEXT NOT NULL REFERENCES knowledge_versions(knowledge_version_id),
  approved_package_object_id TEXT NOT NULL UNIQUE REFERENCES sealed_objects(object_id),
  status TEXT NOT NULL CHECK (status IN ('CANDIDATE','APPROVED','WITHDRAWN','BLOCKED')),
  reviewed_at INTEGER,
  approved_at INTEGER,
  created_at INTEGER NOT NULL,
  CHECK (status <> 'APPROVED' OR
    (reviewed_at IS NOT NULL AND approved_at IS NOT NULL AND approved_at >= reviewed_at))
) STRICT;
CREATE INDEX approvals_version ON publication_approvals(knowledge_version_id, status);
```

Local OCR status records no actual text, content or model prompt. Heavy extraction runs in the approved isolated active browser. Owner selects exact reviewed sanitized excerpt, language, safe source label and authorized topic associations; save immutable sealed approval package. Record explicit approval time; approval package cannot be silently changed in place. The trusted publication operation validates current knowledge policy/version, lineage and owner approval and copies only the reviewed eligible excerpt fields to public projection. Private originals are never copied or linked by public ID. Withdraw creates immediate serving deny before cleanup; candidate/failed/blocked material never published. Approval records from restore are historical until explicitly reviewed and republished.

### 8.5 Owner-only conversations and memory

```sql
-- DESIGN ONLY: each VAULT slot, part 5
CREATE TABLE conversation_threads (
  thread_id TEXT PRIMARY KEY NOT NULL,
  title_object_id TEXT UNIQUE REFERENCES sealed_objects(object_id),
  state TEXT NOT NULL CHECK (state IN ('ACTIVE','DELETED')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL CHECK (updated_at >= created_at),
  deleted_at INTEGER,
  CHECK (state <> 'DELETED' OR deleted_at IS NOT NULL)
) STRICT;
CREATE INDEX threads_active_updated ON conversation_threads(state, updated_at DESC);

CREATE TABLE conversation_messages (
  message_id TEXT PRIMARY KEY NOT NULL,
  thread_id TEXT NOT NULL REFERENCES conversation_threads(thread_id),
  sequence_no INTEGER NOT NULL CHECK (sequence_no >= 0),
  role TEXT NOT NULL CHECK (role IN ('OWNER','ASSISTANT')),
  message_object_id TEXT NOT NULL UNIQUE REFERENCES sealed_objects(object_id),
  state TEXT NOT NULL CHECK (state IN ('ACTIVE','REDACTED','DELETED')),
  created_at INTEGER NOT NULL,
  UNIQUE (thread_id, sequence_no)
) STRICT;
CREATE INDEX messages_thread_state ON conversation_messages(thread_id, state, sequence_no);

CREATE TABLE message_sources (
  message_id TEXT NOT NULL REFERENCES conversation_messages(message_id),
  source_resource_id TEXT NOT NULL,
  source_version_id TEXT NOT NULL,
  source_policy_revision INTEGER NOT NULL CHECK (source_policy_revision >= 1),
  PRIMARY KEY (message_id, source_resource_id)
) STRICT;
CREATE INDEX message_sources_resource ON message_sources(source_resource_id, source_version_id);

CREATE TABLE memory_items (
  memory_id TEXT PRIMARY KEY NOT NULL,
  thread_id TEXT NOT NULL REFERENCES conversation_threads(thread_id),
  source_message_id TEXT NOT NULL REFERENCES conversation_messages(message_id),
  memory_object_id TEXT NOT NULL UNIQUE REFERENCES sealed_objects(object_id),
  state TEXT NOT NULL CHECK (state IN ('ACTIVE','RETIRED','BLOCKED')),
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX memory_by_thread ON memory_items(thread_id, state, created_at);
```

No public or restricted transcript table exists; the application has one owner. Store only owner/assistant messages in encrypted objects. Memory derivative belongs to one thread and one eligible active source message; multi-thread context may be retrieved from eligible individual records, not a persistent cross-thread summary that breaks deletion semantics. For composite summaries, use several independently scoped memory items rather than lose source lineage. Verify source message belongs to same thread; FKs alone do not prove the equality. Current thread state and message-source resource version/revision checked before memory or answer reuse. If a source changed, do not treat earlier answer as current fact. On source deletion redact/block assistant messages and memory derivatives known to depend on it and track cleanup; independent owner-authored messages may persist until owner deletes thread/history. A deleted thread is immediately excluded from both viewing and retrieval, then its messages/derivatives are cleaned. Do not send any of these payloads to external AI.

### 8.6 Owner-generated drafts and artifacts

```sql
-- DESIGN ONLY: each VAULT slot, part 6
CREATE TABLE generation_drafts (
  draft_id TEXT PRIMARY KEY NOT NULL,
  document_kind TEXT NOT NULL CHECK (document_kind IN ('RESUME','LETTER','REPORT')),
  draft_object_id TEXT NOT NULL UNIQUE REFERENCES sealed_objects(object_id),
  status TEXT NOT NULL CHECK (status IN ('DRAFT','REVIEWED','BLOCKED','DELETED')),
  created_at INTEGER NOT NULL,
  reviewed_at INTEGER,
  updated_at INTEGER NOT NULL CHECK (updated_at >= created_at),
  CHECK (status <> 'REVIEWED' OR reviewed_at IS NOT NULL)
) STRICT;

CREATE TABLE generation_sources (
  draft_id TEXT NOT NULL REFERENCES generation_drafts(draft_id),
  source_resource_id TEXT NOT NULL,
  source_version_id TEXT NOT NULL,
  source_policy_revision INTEGER NOT NULL CHECK (source_policy_revision >= 1),
  PRIMARY KEY (draft_id, source_resource_id)
) STRICT;
CREATE INDEX generation_sources_resource
  ON generation_sources(source_resource_id, source_version_id);

CREATE TABLE generated_artifacts (
  artifact_id TEXT PRIMARY KEY NOT NULL,
  draft_id TEXT NOT NULL REFERENCES generation_drafts(draft_id),
  format TEXT NOT NULL CHECK (format IN ('TXT','PDF','DOCX')),
  artifact_object_id TEXT NOT NULL UNIQUE REFERENCES sealed_objects(object_id),
  status TEXT NOT NULL CHECK (status IN ('READY','BLOCKED','DELETED')),
  plain_bytes INTEGER NOT NULL CHECK (plain_bytes BETWEEN 1 AND 10000000),
  created_at INTEGER NOT NULL,
  expires_at INTEGER CHECK (expires_at IS NULL OR expires_at > created_at)
) STRICT;
CREATE INDEX generated_draft ON generated_artifacts(draft_id, status);
CREATE INDEX generated_expiry ON generated_artifacts(status, expires_at);
```

Use local draft generation and review, encrypted saved artifacts only if requested by owner; otherwise direct local export requires no persisted file. Existing reviewed draft is immutable for export; modifying reviewed content creates a new draft/version. All generated files remain Private, not original documents and not part of 100-original count, and not eligible for identity document generation or public grant. Check reviewed draft state, source validity and artifact/object format/size on save/download. Proposed behavior: if a source is deleted/withdrawn from applicable private use, block database-stored derived drafts/artifacts based on that source and track cleanup, informing owner; already downloaded copies cannot be recalled. Exact user-facing generated retention/expiry is owner-reviewable. Default budget is 30 MB retained generated content, not an unbounded output cache.

## 9. Physical schema design — PUBLIC_DB

The public Worker binds only this DB and the approved public-only external AI capability. No public table has vault resource IDs, private original metadata, private source provenance, owner UID, private embeddings, private prompts, raw visitor questions or visitor conversation transcripts. All fact/topic revisions entering this DB must already be reviewed for public release.

### 9.1 Public gate and reviewed topic catalog

```sql
-- DESIGN ONLY: PUBLIC_DB, part 1
CREATE TABLE public_gate (
  singleton_id INTEGER PRIMARY KEY CHECK (singleton_id = 1),
  public_epoch TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('PAUSED','OPEN')),
  manual_pause INTEGER NOT NULL CHECK (manual_pause IN (0,1)),
  gate_revision INTEGER NOT NULL CHECK (gate_revision >= 1),
  mutation_fence INTEGER NOT NULL CHECK (mutation_fence >= 0),
  mutation_ref TEXT,
  updated_at INTEGER NOT NULL,
  CHECK (manual_pause = 0 OR mode = 'PAUSED')
) STRICT;

CREATE TABLE topic_versions (
  topic_id TEXT NOT NULL,
  topic_revision_id TEXT NOT NULL,
  label_en TEXT NOT NULL CHECK (length(label_en) BETWEEN 1 AND 200),
  label_te TEXT NOT NULL CHECK (length(label_te) BETWEEN 1 AND 200),
  canonical_question_en TEXT NOT NULL CHECK (length(canonical_question_en) BETWEEN 1 AND 300),
  canonical_question_te TEXT NOT NULL CHECK (length(canonical_question_te) BETWEEN 1 AND 300),
  approved_at INTEGER NOT NULL,
  PRIMARY KEY (topic_id, topic_revision_id)
) STRICT;

CREATE TABLE active_topics (
  topic_id TEXT PRIMARY KEY NOT NULL,
  topic_revision_id TEXT NOT NULL,
  public_epoch TEXT NOT NULL,
  activated_at INTEGER NOT NULL,
  FOREIGN KEY (topic_id, topic_revision_id)
    REFERENCES topic_versions(topic_id, topic_revision_id)
) STRICT;
```

Topic labels/canonical questions are fixed safe curated choices, not visitor prompts or private-derived labels. No automatically imported private topic manifest. If topic facts are removed, use new/current epoch and exact active association checks. Topic catalog may reveal only explicitly approved public categories; revalidate state before serving. Topic revisions are immutable; active pointer changes by a reviewed operation. Public topic bootstrap requires explicit owner review, starts paused. To avoid repeated copying or public cache staleness, only active topic labels/vectors are eligible for catalog.

### 9.2 Public topic vectors and approved fact projection

```sql
-- DESIGN ONLY: PUBLIC_DB, part 2
CREATE TABLE public_models (
  model_spec_id TEXT PRIMARY KEY NOT NULL,
  model_locator TEXT NOT NULL,
  pinned_revision TEXT NOT NULL,
  weights_sha256 BLOB NOT NULL CHECK (length(weights_sha256) = 32),
  dimensions INTEGER NOT NULL CHECK (dimensions BETWEEN 1 AND 2048),
  vector_type TEXT NOT NULL CHECK (vector_type = 'F32LE'),
  distance_metric TEXT NOT NULL CHECK (distance_metric IN ('COSINE','DOT')),
  normalized INTEGER NOT NULL CHECK (normalized IN (0,1)),
  state TEXT NOT NULL CHECK (state IN ('APPROVED','RETIRED'))
) STRICT;

CREATE TABLE public_topic_vectors (
  topic_id TEXT NOT NULL,
  topic_revision_id TEXT NOT NULL,
  model_spec_id TEXT NOT NULL REFERENCES public_models(model_spec_id),
  locale TEXT NOT NULL CHECK (locale IN ('en','te')),
  vector BLOB NOT NULL CHECK (length(vector) BETWEEN 4 AND 8192 AND length(vector) % 4 = 0),
  PRIMARY KEY (topic_id, topic_revision_id, model_spec_id, locale),
  FOREIGN KEY (topic_id, topic_revision_id)
    REFERENCES topic_versions(topic_id, topic_revision_id)
) STRICT;

CREATE TABLE fact_versions (
  publication_id TEXT NOT NULL,
  public_revision_id TEXT NOT NULL,
  approved_excerpt TEXT NOT NULL CHECK (length(approved_excerpt) BETWEEN 1 AND 8000),
  safe_source_label TEXT NOT NULL CHECK (length(safe_source_label) BETWEEN 1 AND 200),
  locale TEXT NOT NULL CHECK (locale IN ('en','te','mixed')),
  approved_at INTEGER NOT NULL,
  PRIMARY KEY (publication_id, public_revision_id)
) STRICT;

CREATE TABLE active_facts (
  publication_id TEXT PRIMARY KEY NOT NULL,
  public_revision_id TEXT NOT NULL,
  public_epoch TEXT NOT NULL,
  activated_at INTEGER NOT NULL,
  FOREIGN KEY (publication_id, public_revision_id)
    REFERENCES fact_versions(publication_id, public_revision_id)
) STRICT;

CREATE TABLE fact_topics (
  publication_id TEXT NOT NULL,
  public_revision_id TEXT NOT NULL,
  topic_id TEXT NOT NULL,
  topic_revision_id TEXT NOT NULL,
  PRIMARY KEY (publication_id, public_revision_id, topic_id, topic_revision_id),
  FOREIGN KEY (publication_id, public_revision_id)
    REFERENCES fact_versions(publication_id, public_revision_id),
  FOREIGN KEY (topic_id, topic_revision_id)
    REFERENCES topic_versions(topic_id, topic_revision_id)
) STRICT;
CREATE INDEX facts_by_topic
  ON fact_topics(topic_id, topic_revision_id, publication_id, public_revision_id);
```

Public embeddings are only vectors of explicitly approved public topic labels; do not copy any private embeddings or send a visitor's unrestricted question/embedding to the cloud model. Verify actual vector length against pinned dimensions, finite value and model spec. Locale and opaque topic IDs select fixed canonical question; approved fact excerpt is bounded again by actual prompt token budget before model call. Source label is safe owner-reviewed text, not raw source filename/internal path. Length limits above are character constraints; service additionally validates UTF-8 byte length, actual tokens, language rendering, eligibility and privacy. No private approval IDs/copied provenance in PUBLIC_DB. Remove old inactive excerpt/topic/vector records after controlled withdrawal/reconciliation; historical provider backups have the documented limitation.

### 9.3 Public AI budget ledger (no visitor history)

```sql
-- DESIGN ONLY: PUBLIC_DB, part 3
CREATE TABLE daily_budgets (
  utc_day TEXT NOT NULL CHECK (length(utc_day) = 10),
  budget_scope TEXT NOT NULL CHECK (budget_scope IN ('PUBLIC','OWNER_PUBLIC','PUBLICATION')),
  max_neurons INTEGER NOT NULL CHECK (max_neurons BETWEEN 0 AND 10000),
  max_dynamic_requests INTEGER NOT NULL CHECK (max_dynamic_requests >= 0),
  max_ai_calls INTEGER NOT NULL CHECK (max_ai_calls >= 0),
  admitted_dynamic_requests INTEGER NOT NULL DEFAULT 0 CHECK (admitted_dynamic_requests >= 0),
  admitted_ai_calls INTEGER NOT NULL DEFAULT 0 CHECK (admitted_ai_calls >= 0),
  held_neurons INTEGER NOT NULL DEFAULT 0 CHECK (held_neurons >= 0),
  settled_neurons INTEGER NOT NULL DEFAULT 0 CHECK (settled_neurons >= 0),
  state TEXT NOT NULL CHECK (state IN ('OPEN','PAUSED','CLOSED')),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (utc_day, budget_scope)
) STRICT;

CREATE TABLE ai_reservations (
  ai_reservation_id TEXT PRIMARY KEY NOT NULL,
  utc_day TEXT NOT NULL,
  budget_scope TEXT NOT NULL,
  hold_neurons INTEGER NOT NULL CHECK (hold_neurons > 0),
  actual_neurons INTEGER CHECK (actual_neurons >= 0),
  state TEXT NOT NULL CHECK (state IN (
    'RESERVED','DISPATCHED','SETTLED','UNCERTAIN','CANCELLED'
  )),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL CHECK (updated_at >= created_at),
  FOREIGN KEY (utc_day, budget_scope)
    REFERENCES daily_budgets(utc_day, budget_scope),
  CHECK (state <> 'SETTLED' OR actual_neurons IS NOT NULL)
) STRICT;
CREATE INDEX ai_reservations_reconcile ON ai_reservations(state, updated_at);
CREATE INDEX ai_reservations_day ON ai_reservations(utc_day, budget_scope);
```

Use aggregate counters, no topic ID, raw question, visitor ID, conversation, IP, model payload or answer in reservation rows. Dynamic requests also consume global platform quota even if app rejects them. A synthetically tested limiter/admission ledger checks public gate, current UTC bucket, public vs trusted internal owner-public scope, total scope budget and provider headroom. Only an authenticated internal Owner API call with approved public topic can consume OWNER_PUBLIC allocation—anonymous clients cannot assert that role. Publication cloud work receives only approved public content; browser local embedding remains preferred. Reserve estimated neurons before initiating one call; mark DISPATCHED before external invocation. A timeout with unknown charging remains UNCERTAIN and held, pauses affected path pending reconciliation; no retry that might double-spend. Actual usage may exceed estimate, so do not constrain settled_neurons <= target; record reality then pause. Never assume app counters are exact account-wide provider costs. Free plan hard limits and verified no-billing configuration are mandatory. No permanent visitor transcripts or per-person query logs; short-lived opaque reservations and daily aggregate usage may persist only for cost control.

## 10. Referential integrity, transaction boundaries and query patterns

### 10.1 Integrity layers

| Invariant | Enforced by schema | Additional required service check |
|---|---|---|
| One fixed owner | owner_id singleton check, unique Firebase UID | UID configured, provider registration controls, correct verified identity and owner role |
| Valid session/grant | Hash uniqueness, local FK, timestamp ordering | Server clock expiry, role/owner epoch, active generation, parent grant state, current policy revision, action |
| Single active vault | system_state singleton slot/generation | Slot state/generation/fence matches, restore gate, no stale lease |
| Resource policy version | Unique generation+resource/current version and policy checks | Cross-DB exact version belongs to correct typed vault record, ACTIVE and correct source; no identity-lock clearing |
| Original chunk shape | PK, unique nonce, payload/tag lengths | Exactly all expected chunks/bytes, authorized object type, MAC/tag validation and immutable integrity manifest |
| File size / aggregate | Original per-row cap + capacity ledger CHECK | Conditional atomic reservation, actual physical growth, count and commit deltas; reconcile on partial failure |
| Publication | Active pointer FKs, unique active mapping | Owner confirmation, exact excerpt/version/dependencies, safe topics, current gate and public epoch; trusted publisher |
| Memory/source lifecycle | Local FK, active/retired state | Verify active private thread/source; stale source blocks derivative; visitor persistence prohibited |
| Model vectors | Model/embedding FKs, bounded vector bytes in public | Matching pinned model/dimension, finite float, same normalization, permitted visibility |
| Restore | Backup job constraints, generation pointer | Staged validation, fence, restore review, fresh auth epoch and publication disabled |
| Cost | Daily counters and reservation keys | Atomic admission, actual provider/remaining quota, no paid fallback, uncertain usage pause |

No local FK follows a cross-database resource. Store opaque linkage, verify correct generation/version and type at service boundary. Use default D1 FK enforcement; migrations requiring deferred checking must still end valid. Never use cascade as an authorization or privacy mechanism. Child physical cleanup explicit and bounded, then delete referenced parent/objects only after removing dependent references; cascade on sealed chunks only removes a single unreferenced object (maximum 40 rows including manifest), after policy deny. Keep tombstones in Control until dependency reconciliation/restore review and safe retention criteria.

### 10.2 Query strategy and indexes

| Operation | Indexed lookup/path | Access/filter behavior |
|---|---|---|
| Owner session | Unique token_digest, owner/epoch index | Fresh session and enabled account; token verification, time checks |
| Restricted link redemption | Unique grant/token digest and session digest | Scope join on exact generation/resource/version/action and policy revision |
| Owner document search | Current CONTROL_DB resource list by generation/kind/status + primary version in active vault | Bounded pagination, decrypt only authorized metadata in browser; no plaintext full text search |
| File download | Policy resource PK → exact document version PK → object PK → chunk PK ordinal | Authenticate every request; fetch only requested bounded chunk plus manifest |
| Knowledge retrieval | Current guard → permitted knowledge version → ordered chunks, model-specific vectors | Validate parent source; browser rank top-k, fetch eligible source labels only |
| Publication withdrawal | Publication map source index, dependencies source index | Resolve all affected projection revisions; gate pause if uncertain |
| Public retrieval | Active topic, fact_topics index, active fact version and public epoch | Only active topic & fact versions, latest public gate, bounded 5 evidence items proposed |
| Public budget | Daily budget scope PK and reservations day/state indexes | Admission only, no transcript scans |
| Owner memory | Active thread updated index, messages thread/sequence, memory thread/status | Private-only bounded retrieval; check evidence validity |
| Cleanup | Operation/processing/expiry indexes; source and generation dependency indexes | Small pages, logical deny before wipe, budget-aware |
| Audit | Safe timestamp/type indexes | Owner-only recent-range filter and pagination |

Use index-backed keyset pagination by stable sort tuple (updated_at + ID or sequence/ID) instead of expensive unbounded OFFSET. Include tie-break ID in final query and add composite indexes if observed query plans require it. Avoid SELECT * on BLOB tables; metadata list never reads original chunk rows. For D1 cost, scanned rows count, and secondary index writes have cost [S02]. Do not add speculative indexes on ciphertext, document text, high-volume request events or raw tokens. Use actual explain/query-plan, row read/write metrics and CPU benchmark in later authorized validation.

### 10.3 Atomic admission and cross-database rule

Within one D1 DB, use a single conditional SQL statement or a supported transactional `batch()`. A conditional UPDATE returning zero rows is not itself a SQL error; application must check rows affected or design dependent statements with a deterministic conditional/constraint so that an unsuccessful admission does not create reservations. For example, propose inserting the reservation conditionally from the current ledger, then incrementing the ledger only when that specific new reservation exists; ensure the ledger update succeeds or causes a transaction rollback. A duplicate reservation must be handled before incrementing, not incremented twice. If a safe atomic D1 admission pattern cannot be demonstrated, block concurrent uploads. Never assume a batch aborts just because one statement's predicate matched no rows.

For example, design a unique reservation insertion gated on current capacity plus matching generation and a successful ledger update; use one local transaction/batch plus constraint/conditional insert protocol validated in D1. An illustrative **condition**, not an implementation, is:

```sql
-- Admission predicate illustration only; complete batch protocol must be tested.
-- Bind server-calculated increments, never trust client quota values.
UPDATE capacity_ledgers
SET reserved_original_count = reserved_original_count + ?,
    reserved_original_delta = reserved_original_delta + ?,
    staging_reserved_bytes = staging_reserved_bytes + ?,
    updated_at = ?
WHERE generation_id = ? AND state = 'OPEN'
  AND originals_count + reserved_original_count + ? <= 100
  AND original_bytes + reserved_original_delta + ? <= 250000000
  AND staging_reserved_bytes + ? <= 25000000;
```

**Never make a cross-DB transaction claim.** Control holds policy, journal and locks. Each participant local write is idempotent and fenced; use operation IDs, expected generation + version + revision and fresh status checks. Return success only after relevant authoritative commit. During ambiguity, deny affected access, retain reservation and reconcile. A stale worker must not use an old cached lock to update another DB; fence participants in local transactions before writing, verify operation/fence, keep lock until known safe completion, and on takeover advance each participant gate before proceeding. Recovery cannot reopen serving simply because an older operation timed out.

## 11. Storage sizing and concurrency design

### 11.1 Capacity budget

| Item | Target per active or staged vault |
|---|---:|
| Current managed original content | 250 MB |
| Confidential metadata, OCR text, chunks, embeddings and owner memory | 40 MB |
| Retained generated drafts/artifacts | 30 MB |
| Temporary replacement/upload/staging allocation | 25 MB |
| Physical database headroom (encryption/manifests/pages/indexes/retired cleanup) | 55 MB |
| **Physical soft ceiling** | **400 MB** |

Each vault's 400 MB target is below the documented 500 MB Free DB limit. Control/public 30 MB each; two slots plus Control/Public = 860 MB, below 5 GB account limit on paper. Actual account has to have capacity available. Product limits and physical limits are distinct. Use latest provider physical bytes, recent reconciliation and conservative delta estimate prior to admission; reject when unknown or observed/estimated physical occupancy crosses soft ceiling. The 100 MB difference from 500 MB is additional provider safety margin, not extra authorized content. D1 time-travel/retired copy overhead/measurement lag must be reviewed; cleanup does not guarantee immediate reclaimed pages.

For one max-size original: ceil(10,000,000 ÷ 262,144) = 39 data chunks + 1 manifest row. At the aggregate limit and 100 originals, conservative upper bound ceil(250,000,000 ÷ 262,144) + 99 = 1,053 data chunks plus 100 manifest rows, excluding metadata, derivatives, generated files, keys, indexes and backups. Each max-sized encrypted data chunk is 262,160 bytes of ciphertext+tag plus nonce/MAC/row metadata; well below 2,000,000-byte individual row cap on paper. Test actual encoding and memory with the D1 binding; do not rely on current example sizes as throughput guarantee.

### 11.2 Concurrent reservation and finalization

1. Owner upload initiation validates session, exact declared size/type, resource version and eligibility. Server calculates holds: new file count +1, original delta = file bytes, staged budget conservative cipher/manifest/page estimate. Replacement reserves count 0 and original delta = max(new - old, 0), but holds full new staging space until commit, including overhead. Extra metadata/derivative holds use their category.
2. In CONTROL_DB, create operation and reservation, atomically apply logical holds using current ledger and actual physical-admission check. Concurrent requests cannot both consume same remaining bytes/count. A resource cannot have two open original reservations; conflicting attempts fail. Reserve before sending any chunk.
3. Vault stages unique object/version with operation/reservation references, current generation and fence. Each chunk is individually validated and encrypted; duplicate exact content resumes safely. No unchecked orphan staging.
4. Finalization proves manifest, bytes, count and local READY original. Claim control mutation fence, revalidate session/current resource and reservation. For replacement, deactivate affected public projection and invalidate grant/source guard before acknowledgment; do not activate new version while any dependency could still serve stale content.
5. In one controlled CONTROL_DB commit, set resource policy current version/revision, move held logical values to committed, calculate original count/byte delta, update operation/reservation state. The old bytes physically still exist; staging/retired overhead remains charged until observed cleanup. If local object is READY but Control commit didn't happen, object is inaccessible and reservation retained; reconcile or securely clean. If Control commit ambiguous, retry by operation status/fingerprint, never double-increment.
6. Logical release / cleanup only after relevant durable cleanup proof. Reservation expiration means unavailable and scheduled for controlled reclamation; it is not permission to instantly reallocate before cleanup. If full staging capacity or physical headroom unavailable, block new work; preserve current safe data.
7. Restore uses a new generation ledger for the inactive slot; never consumes active original quota as duplicate managed originals, but physical account limit includes both slots. Old generation remains inaccessible after switch and is cleaned within policy.

### 11.3 Public daily resource accounting

Approved architecture proposed 10,000 free neurons/day from provider; illustrative application envelopes PUBLIC 4,000, OWNER_PUBLIC 2,000, PUBLICATION 1,000 and 3,000 unallocated provider headroom, with conservative initial 50-neuron hold and 80 eligible public cloud generation calls/day cap. Proposed public dynamic admission 500/day. These are not measured consumption or guaranteed owner reservation. Store UTC day buckets; closed/paused blocks new holds. A dynamic request generally still consumes provider quota after rejection; exact account-wide and per-role limits are not provider reservations. Meter D1 row costs including index writes, anonymous abuse pressure and failed calls; synthetic exhaustion tests are mandatory. Pause public AI when low, preserve owner/file functions where their own resources remain, no paid model or subscription fallback.

## 12. Data lifecycle and consistency algorithms

### 12.1 Upload lifecycle

```mermaid
stateDiagram-v2
  [*] --> Pending: operation reserved
  Pending --> Staged: encrypted chunks
  Staged --> Verified: manifest checked
  Staged --> Cleanup: invalid/expired
  Verified --> Active: authoritative policy commit
  Verified --> Reconcile: commit uncertain
  Reconcile --> Active: proven commit
  Reconcile --> Cleanup: proven no commit
  Active --> Blocked: revoke/reclassify/delete
  Blocked --> Cleanup: authorized cleanup
  Cleanup --> [*]: release verified
```

These are logical cross-store stages, not a literal single enum table. Original file and extraction job are independent. Quarantined/unsafe original remains blocked; eligible safe original can remain owner-downloadable even if OCR/index fails. No auto-publish after OCR success. Local job records are advisory; when browser submits extracted/derived payload, verify current source version and policy/parent before commit. Old pending jobs cannot write derivatives into new generation/version. Use bounded pages/retries, no unattended remote confidential job.

### 12.2 Public publication / withdrawal protocol

```mermaid
sequenceDiagram
  actor O as Owner
  participant C as Control DB
  participant V as Active vault
  participant P as Public DB
  O->>V: Review exact safe excerpt
  V-->>O: Explicit versioned approval
  O->>C: Request publication
  C->>C: Claim mutation lock and new fence
  C->>P: Pause serving and establish fence
  C->>V: Verify approval, source, object, current generation
  C->>C: Validate policy and store dependency map pending
  C->>P: Insert only reviewed public projection
  C->>C: Verify maps and commit active intent
  C->>P: Set active pointers and reopen if safe
  C->>C: Journal complete and release lock
  P-->>O: Approved public fact available through public Q&A
```

Protocol order is deliberate. A public projection cannot become eligible before approved content and dependency map are validated, and serving stays paused during ambiguity. Public DB gate revision increments on every activation/withdrawal affecting terms; public answer uses captured epoch+revision and fact/topic versions then fresh recheck before returning. If revision changed, discard candidate answer; no stale cache or unrevalidated streaming. Model already sent approved data before withdrawal cannot be recalled.

Withdrawal/delete/reclassification/replacement: claim control lock/fence, pause public serving and remove all affected active fact pointers in Public DB using private mapping+dependencies. If dependencies uncertain, remain fail-closed globally. Then commit updated resource policy revision/version/state and grant invalidation in control with relevant journals; deactivate derived child guards and known memory/generation dependency paths; old objects become inaccessible. Verify relevant projections removed before resuming. A public pause is respected if manually paused. If Public DB cannot confirm pause/deactivation, do not acknowledge withdrawal/private change as committed; public requests failing their gate read are denied. If service returns while withdrawal still pending, keep manual/public mutation pause where established and reconcile; never claim private state changed or unpublication succeeded when it did not. Already-delivered content or previously approved content sent to the public AI before a successful withdrawal cannot be recalled.

### 12.3 Restriction and reclassification

A grant's scope tuple is immutable. Every access evaluates active grant, expiry, grant session, current generation, exact resource version/revision, resource lifecycle and Restricted state, action, identity lock, parent/source ancestry. Revocation is a local authoritative update: revoke header and invalidate redemption sessions (header denial alone blocks every derived session). Change resource policy revision on update/reclassification/replacement/deletion, so all capture tuples fail even if grant rows retained for audit. Do not modify scopes silently to a new version. If private/identity classification would contradict resource state, block until reviewed. Public original files remain inaccessible even when an approved excerpt exists. Restricted link forwarded to another holder grants only exact resource scope; owner warning remains.

### 12.4 Deletion and retention

| Data category | Immediate logical action | Physical policy (proposed; validate retention) |
|---|---|---|
| Original document/version | Withdraw dependent public facts before commit, mark guard DELETED/revised, deny grants/downloads, invalidate child derivatives | Bounded deletion of references, encrypted chunks/manifest and metadata, retire/remove wrapped data keys; retain opaque tombstone until reconciliation |
| Knowledge version | Deny current retrieval, withdraw dependent projections, invalidate vectors/chunks and memory/source references | Purge encrypted text/derivatives and mappings after checks |
| Owner conversation/thread | Set thread DELETED, deny thread and derivative retrieval immediately | Remove thread-owned encrypted messages/memory/objects after dependent refs removed |
| Source-linked generated files | Block affected stored derived drafts/artifacts and notify owner | Apply controlled cleanup; downloaded owner copy unaffected |
| Visitor context | Temporary browser-memory context only; never write messages/vectors to DB | Tab close/session expiry (proposed 30 min idle); no durable transcript |
| Sessions and grants | Revoke/expire; deny current request | Delete expired/revoked tokens after bounded audit/reconciliation retention, keep safe event only |
| Audit/aggregate usage | Owner-only review of structured events | Proposed 30 days, bounded cleanup; no content/payload |
| Login counters | Expire windows | Proposed transient hours/one-day maximum; no raw client info |
| Staging/operations | Expired reservation blocks new use; reconcile | Proposed 24-hour expiry, only release holds after actual tracked cleanup; retain unresolved journals |
| Public fact history | Current pointer removed immediately before mutation ack, no stale response | Delete inactive versions/labels/vectors under appropriate dependency cleanup |
| Backups | No remote recall of owner file | Owner encrypted custody; provider D1 Time Travel can retain up to 7 days |
| Retired vault slot | Active pointer no longer selects old generation; block reads, writes and grants | Verified bounded rollback/cleanup deadline determined during feasibility, no indefinite extra copy |

No claim of immediate physical erasure from all third-party history, browser memory or already exported copies. Application keys and encrypted history may remain recoverable depending on provider Time Travel and wrapping key retention. Secure deletion must consider backups, wrapped keys and old generations; retain no raw key in DB. Provider/location/retention review and FG-10 are required before real identity files. For protected data, deletion is not merely a UI soft delete: the server denies all future retrieval and tracks cleanup. Audit doesn't contain content. If actual storage cleanup fails, keep denied and surface safe status to owner.

## 13. Encryption, metadata privacy and key lifecycle

| Element | Representation / trust boundary |
|---|---|
| Original bytes and generated files | AEAD encrypted chunks and manifest in active vault; integrity against exact source bytes |
| Filename, alias, title, sensitive type, source locator, OCR/chunks, confidential vector and conversation | Encrypted typed sealed payload; visible only to authorized service/device; no plaintext search index |
| Public excerpt/tag/source label/vector | Only owner-reviewed public projection; clear text necessary for public-only retrieval; never original source IDs or secret |
| Resource policy and audit | Minimal opaque IDs, kind/boolean/status/version/size/times; sensitive structurally, control DB provider encryption and restricted service access |
| Session/grant secret | Random opaque secret to client; HMAC digest in control, independent secret outside DB |
| Runtime key | Provider Worker secrets, domain-separated wrapping keys; only internal vault service; never stored plaintext DB or Public Worker |
| Backup secret | Owner-controlled recovery secret for separate local backup encryption; not runtime session credential; never logged or uploaded |

Provider disk encryption does not replace application encryption or authorization. Master wrapping key version and object wrapping metadata stored per object, raw key only in secured runtime configuration and short-lived authorized memory. Rotate by verified rewrap process with new version/key and nonce; do not alter ciphertext payload AAD incorrectly. Old key retained only for validated required objects/restore, access scoped; dropping key risks permanent data loss. Generation/slot binding prevents moving encrypted rows into active vault with wrong AAD; restore decrypts owner backup and re-encrypts under fresh destination keys rather than reusing raw master secrets. Model runtime never receives runtime keys or arbitrary SQL. Encryption design is proposed and needs reviewed key custody, recovery, nonce/account isolation, code, deployment and adversarial tests. It is **not zero-knowledge encryption against hosting account/operators**, and valid stolen owner session remains a material risk.

Browser processing: local embedding/OCR/LLM and local generation retrieve permitted decrypted content in bounded operations; no raw confidential/Restricted content, private query vectors or confidential prompts to external AI or analytics. Preserve active-browser temporary memory/data separation; do not store plaintext in localStorage, browser caches or third-party logs. Local app/device compromise remains residual. Public cloud call uses fixed topic and approved excerpts only, never raw visitor question, conversation or private source metadata.

## 14. Backup, restore and generation fencing

```mermaid
sequenceDiagram
  actor O as Owner
  participant C as Control DB
  participant A as Active vault
  participant B as Inactive vault
  participant P as Public DB
  O->>C: Authorize encrypted backup export
  C->>A: Freeze or stable versioned snapshot
  A-->>O: Authorized bounded content stream
  O->>O: Encrypt package with separate recovery secret
  O->>C: Later initiate restore of valid package
  C->>C: Set RESTORING, claim fence, close conflicting access
  C->>P: Pause, invalidate every old active public projection
  C->>A: Freeze writes and old generation
  O->>O: Decrypt and validate encrypted package locally
  C->>B: Stage re-encrypted data under fresh generation
  C->>B: Verify manifest, quotas, local relations and integrity
  C->>C: Verify staged policy map + owner review
  C->>C: Atomically switch active slot/generation and auth epoch
  C->>B: Reconcile active slot state/fence
  C->>C: Open NORMAL only after safe verification
  C-->>O: Login again; grants disabled; public requires new review
```

Diagram shows backup and later restore as separate operations. During a backup, freeze writes or use an explicitly validated consistent versioned snapshot, then release freeze after verified export. Backup package is owner-custodied encrypted file, not raw D1 provider export and no cloud copy of backup retained by product. Include authoritative originals, metadata, classification and identity locks, curated facts/knowledge, owner history, eligible saved artifacts, and encrypted package manifest/format version. Rebuild permitted vectors/indexes from safe source if needed. Include lineage/approval history for owner review, not live permission to publish. Exclude sessions, grant secrets and active grants, runtime master keys, public budget accounting, live lock state, operational logs not required for restoration, and old identity provider tokens. No runtime key exported in plaintext.

Use an approved password KDF and authenticated encrypted package specification with fresh salt/nonce/key handling; backup format and KDF performance must pass target browser tests; never rely on weak password, reuse session key or upload recovery secret. The backup secret is for recovery of exported files, not second authentication factor for ordinary owner downloads. Restore checks package identity/schema compatibility, authenticated manifest, counts, size, integrity, record graph and source policy; rejects corruption, wrong secret or over-limit package before touching active slot. A fresh control generation's resource policies and capacity ledger are staged; compare old tombstones and recovered content, explicitly review restoration of previously deleted data. Restore can only be approved by owner; do not silently resurrect old public/restricted access. If package includes previously deleted items, owner must review (restore may recover historical owner data intentionally; no automatic republishing). Preserve identity locks on restored logical identities; ambiguous provenance defaults Private/blocked. New generation does not reuse old envelope keys/nonces.

Before switch, old writes blocked and all old public facts paused/removed; active pointer changed in one Control DB transaction with epoch increment, new generation/slot validated, auth epoch increment, grant/session deny and old generation retirement. DB activation phase keeps global mode locked/RESTORING until local slot confirms expected generation and fence. Active pointer alone is insufficient if slot state mismatches. Public gate remains paused with fresh public epoch; reissue links and re-review/reproject public facts deliberately. If interrupted before switch, active old slot remains authoritative; safe recovery/reconciliation required before normal operations resume. If switch status ambiguous, control pointer is authority; verify local slot/fence, never auto-switch back and resurrect grants. Standby cleanup/rollback must not reactivate old sessions/links/projections. No old slot can be read simply by changing request slot identifier.

## 15. Migration and operational design (future stage only)

| Sequence | Design-only migration family | Preconditions and verification |
|---|---|---|
| 1 | Control schema tables in dependency order | Reviewed DDL, approved no-cost environment; owner singleton/system state initially disabled/locked, no credentials in seed files |
| 2 | Shared Vault schema applied identically to A/B | Both schema revisions match; empty slots; no real content |
| 3 | Public schema | Initially paused, no active topics/facts until explicit publishing |
| 4 | Synthetic bootstrap / guard checks | Configured fixed UID only after authorized setup, initial active generation, matching slot, capacity ledger and mutation gates |
| 5 | Subsequent schema revisions | Controlled plan, provider migration bookkeeping, supported D1 changes, compatibility and synthetic validation; backup/rollback policy |

Reference migrations belong to separate instance families in future implementation, e.g. control, vault, public migration directories with version history. D1 migration docs describe migration tracking [S11]. Apply shared vault revision to inactive and active only under controlled write/restore policy; mixed incompatible schema versions block serving. Do not disable FKs to bypass invalid data; if supported deferred constraints needed for schema change, ensure no violations at transaction end. Avoid irreversible destructive migration without validated encrypted backup and owner approval. Never seed/password/private data, use production Cloud CLI, create an account, attach payment instrument or apply migrations in this design stage.

Observability: log safe operation codes, counts and durations; monitor provider row metrics, actual DB size and physical overhead, staging/reservation drift, failures and quota state. No payload traces, raw paths or visitor chat. Index plan and migration syntax still need actual D1 compatibility tests on synthetic data; inspect query plans and CPU before activation. Provider Time Travel is supporting evidence only, not permission to independently rewind a DB and revive stale cross-store permissions.

## 16. Database design validation and test specification

**Design-level validation completed:** the reference DDL was loaded into three ephemeral, in-memory local SQLite 3.55.0 connections (one per schema family); all 45 table definitions and 42 explicit index definitions were accepted, and foreign-key checks returned no violations for the synthetic schema checks. Twelve targeted constraint rejection cases behaved as expected: second owner; Public identity-locked policy; over-count, over-byte and over-staging capacity; grant with missing parents; duplicate object nonce; incorrect ciphertext/tag length; invalid chunk count; active public fact without projection; manual pause with OPEN state; and budget greater than 10,000. No persistent database, application code, migrations or cloud resources were created. These checks establish local reference syntax and selected constraint behavior only; they do not test actual AES-GCM operations, streamed integrity, cross-database fencing, authorization service, D1 compatibility, performance, concurrency, real free quotas or security.

Future tests must use fictional records and sensitive marker strings, not real identity files. Report results, actual free limits, performance, provider configuration and blocked requirements before release.

| Test ID | Scenario | Expected DB / policy result |
|---|---|---|
| DBT-01 | Insert second owner; issue session from wrong UID, expired/revoked cookie | Singleton prevents second owner; deterministic service denies wrong/old identity; no password stored |
| DBT-02 | Link scoped to one Restricted exact document version/action; try another, Private/PAN, old version, expired/revoked | Service denies mismatched scope, identity, policy revision or generation; no stale download |
| DBT-03 | Allocate parallel new documents at remaining count/bytes | Atomic reservations prevent exceeding 100/250 MB, no orphan reservation or commit double count |
| DBT-04 | Replace document at full quota with same/larger/smaller size | Hold positive delta + full staging; only committed current original counted; dependency invalidation, physical headroom enforced |
| DBT-05 | Maximum 10 MB file with 39 chunks + manifest; missing/duplicate/conflicting chunks | Unique index/nonce constraints, exact order/bytes/commitment validation, staged until correct; digest matches |
| DBT-06 | Tamper ciphertext/manifest/wrap, change object scope or generation | Authentication/decryption failures, no original served, safe blocked status |
| DBT-07 | Ingest manual/derived Private content and publish selected sanitized fact | No public visibility until explicit exact approval; Public DB contains only approved projection |
| DBT-08 | Withdraw/reclassify/delete during public response, crash between DB steps | Publish gate and current versions rechecked, stale response denied, journal reconciles without public/private inconsistency |
| DBT-09 | Replace source document during OCR/embed job | Reject old version derivative/parent policy; new processing independent |
| DBT-10 | Search private vectors with incompatible model, grant out of scope | Reject wrong model/dimension/vector, retrieve only authorized versions, no external private embedding call |
| DBT-11 | Persist owner memory, delete thread/related source | Owner-only history; immediate deny of deleted/derived, no visitor transcript, cleanup tracked |
| DBT-12 | Generate and save resume/report/letter; source deletion | Private artifacts and reviewed draft, separate output budget, dependent artifacts blocked, no fake identity original |
| DBT-13 | Public/owner-public quotas and unknown call outcome | Atomic hold, duplicate call prevent, uncertain hold paused, no paid fallback |
| DBT-14 | Grant revoke / concurrent download chunk policy change | Fresh check denies subsequent chunk; bytes previously received cannot be recalled |
| DBT-15 | Restore wrong secret / invalid manifest / insufficient capacity | Active state unchanged, grant/owner safe denial, restore staged/blocked |
| DBT-16 | Valid full restore then attempt old sessions, links, projections and old slot | Fresh generation and auth epoch; active A/B pointer single; all old scopes and public revisions denied |
| DBT-17 | Cross-store mutation stale fence and operation retry/crash | Old fence cannot commit, idempotent journal reconciles, lock not auto-unlocked while ambiguous |
| DBT-18 | Search/audit/event/log leak marker and public DB row inventory | No sensitive marker/visitor transcript/private metadata in public DB, model payload or logs |
| DBT-19 | Capacity 100 originals/250 MB envelope and provider physical usage including indexes/restore | Measure active/standby disk growth, row metrics and Worker 10 ms CPU; no reduction unless explicitly approved |
| DBT-20 | Local FK, UNIQUE, CHECK, STRICT and migration compatibility | Enforced on D1-compatible runtime; any unsupported schema feature reviewed and redesigned |
| DBT-21 | Expired staging/journal recovery and physical cleanup | Denied stale stage, holds released exactly once only after verified cleanup |
| DBT-22 | Telugu/English labels, encrypted metadata, restore/time-travel retention | Unicode-safe authorized retrieval; provider history excluded from live auth; review retention and no leak |

## 17. PRD and architecture traceability

| Approved requirement group | Tables/design sections |
|---|---|
| FR-001–007; auth and restricted access | owner_accounts, owner_sessions, login_buckets, resource_policies, restricted_grants, grant_scopes, grant_sessions; §4, §7 |
| FR-008–013; public Q&A | Public gate/topics/facts/active pointers/topic vectors/budgets; §9, §12 |
| FR-014–019; private/restricted chat and original retrieval | resource policies, document/version/objects/chunks, scoped grants, local authorized RAG, owner memory; §7–8 |
| FR-020–025; RAG | knowledge items/versions/chunks/models/embeddings, source guard, publication map; §7–9 |
| FR-026–033; secure vault | Control capacity/reservations, vault original/object/version/chunk; §7–8, §11 |
| FR-034–038; OCR/extraction | processing jobs, knowledge versions/chunks; browser-local and version guard; §8.3–8.4 |
| FR-039–042; approval | publication_approvals, publication_map/dependencies, active facts/topics; §8–9, §12 |
| FR-043–047; generation | generation_drafts/sources/artifacts, encrypted payload, generated quota; §8.6 |
| FR-048–052; conversation memory | conversation_threads/messages, message_sources, memory_items; §8.5 |
| FR-053–056; dashboard/audit | Control policies, operations, audit events, safe aggregate quotas, source/version state; §7, §10–12 |
| FR-057–061; encrypted backup/restore | system_state, vault_slot, backup_jobs, operations, capacity, generation/epochs; §14 |
| FR-062–066; resources | capacity/reservations, owner_usage_daily, daily_budgets/ai_reservations; §11, §15 |
| NFR-001–017 and SEC-01–16 | Separate stores, encryption metadata, scoped fresh policy, bounded resources, recovery, redacted logs and no external private AI; §2–16 |
| Architecture ADR-01–12 | Inherit stack and deployment boundary; direct D1 schema, browser-relative processing, isolation, fail-closed proposals; §1–3 |
| FG-01–10 | Design inputs only; no PASS asserted from schema or documentary review; §18 |

## 18. Feasibility gates and residual risks

| Gate | Contribution of this design | Status |
|---|---|---|
| FG-01 independent free hosting | Architecture unchanged; database separate from laptop | Pending runtime |
| FG-02 persistent storage/data | Four-slot topology and encrypted chunked schema specified | Candidate / pending actual D1 compatibility, CPU and capacity |
| FG-03 public AI/embedding | Public-only approved projection, topic vectors and budgets | Pending model, quota, answer quality |
| FG-04 confidential browser-local processing | Encrypted authorized source/chunk/model data, no cloud private AI path | Pending supported-device isolation and performance; remote private AI remains blocked |
| FG-05 password-only auth | Fixed UID, app session epochs, digests, grant checks | Pending provider signup control, recovery and security tests |
| FG-06 document limits | Original quotas, reservations, chunk shape, physical budgets | Pending measured 100/10MB/250MB and integrity |
| FG-07 no-cost/owner priority | Logical ledgers, pause state and conservative free caps | Pending actual billing/account evidence and quota stress |
| FG-08 encrypted backup/restore | Active/standby generations, journal and fresh permissions | Pending full-size encrypted synthetic restore |
| FG-09 languages, OCR and document export | Storage for encrypted derivatives and local generated files | Pending Telugu, PDF/DOCX, device and library quality |
| FG-10 real confidential data | Privacy and security design, identity lock and access control | Blocked for real data until release review, tests and explicit owner authorization |

Key residual risks: D1 BLOB conversion/crypto may exceed Worker 10 ms; physical SQLite page/index overhead or provider shared usage may exceed proposed budget; stale/cross-DB reconciliation mistakes could disclose or block data; cloud account operators and stolen valid owner sessions may expose sensitive data; browser device capability/isolation not yet established; provider retention/time travel may keep encrypted historical content; existing shared/downloaded copies cannot be revoked. None is removed merely by a schema. No other always-on laptop or paid infrastructure introduced. If any mandatory gate fails, document verified result and obtain explicit owner decision to revise design/limit or block affected capability. Do not silently enable external AI, paid storage or lower quota targets.

## 19. Owner review decisions and next deliverable

Database design approval is requested for:

- Four instance topology, Control authority, public projection and A/B generation model.
- Proposed STRICT SQL schema, local key/foreign-key/index constraints and exact version-bound grants.
- Encrypted per-object binary chunks, key/manifest contract, encrypted metadata and private-only owner memory.
- Original 100/10 MB/250 MB cap and proposed 40 MB derivative, 30 MB generated, 25 MB staging, 400 MB/vault soft budgets subject to feasibility.
- Fail-closed cross-DB journals/fences, publication pause/withdrawal and restore with new auth/generation.
- Proposed retention, source-dependent generated/memory cleanup and safe recovery behavior. Default limits/configuration are proposed and reviewable; no reduction to approved original target without further approval.
- All residual risks and pending gates listed above.

**Next:** after explicit approval, prepare **MySelf AI API Design Document v1.0** based on the three approved inputs, including route groups, authentication, request/response schemas, idempotency, error codes, chunk streaming, browser processing handoffs, safe public topics and capability/permission mapping. API design is also documentation only. Development, cloud provisioning and real confidential data are not authorized by database or API design approval alone.

| Stage | Status |
|---|---|
| Requirements baseline | Approved |
| Product Requirements Document v1.0 | Approved |
| System Design Architecture v1.0 | Approved (with pending feasibility gates) |
| Database Design Document v1.0 | Prepared; owner review pending |
| API Design Document v1.0 | Not started |
| Implementation, paid services, live infrastructure and deployment | Not started; not authorized |
| Real confidential files | Not authorized; FG-10 blocked |

## 20. Sources and implementation references

Internal sources: the owner's saved MySelf AI PRD v1.0 (approved) and MySelf AI System Design Architecture v1.0 (approved). Reviewed their current saved revisions; no changes made to either. External sources checked 31 December 2026; confirm actual plan and implementation compatibility later.

| ID | Official source | Relevance |
|---|---|---|
| S01 | [Cloudflare D1 platform limits](https://developers.cloudflare.com/d1/platform/limits/) | Instance/storage/row/binding limits |
| S02 | [Cloudflare D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) | Free daily/account quotas, scans and index write accounting |
| S03 | [D1 Database API](https://developers.cloudflare.com/d1/worker-api/d1-database/) | Prepared statements, batch atomicity and transaction limitations |
| S04 | [D1 SQL statements](https://developers.cloudflare.com/d1/sql-api/sql-statements/) | SQLite SQL/PRAGMA behavior, unsupported raw transaction control |
| S05 | [D1 foreign keys](https://developers.cloudflare.com/d1/sql-api/foreign-keys/) | Enforced local FKs and deferred constraints |
| S06 | [D1 Workers Binding API and type conversion](https://developers.cloudflare.com/d1/worker-api/) | STRICT table recommendation and binary values |
| S07 | [D1 read replication and sessions](https://developers.cloudflare.com/d1/best-practices/read-replication/) | First-primary/fresh policy read design |
| S08 | [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) | Free CPU, memory, request limits |
| S09 | [D1 data security](https://developers.cloudflare.com/d1/reference/data-security/) | Provider encryption and TLS |
| S10 | [D1 Time Travel and backups](https://developers.cloudflare.com/d1/reference/time-travel/) | Free 7-day historical recovery and deletion limitation |
| S11 | [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/) | Future migration history and ordering |
| S12 | [Workers Web Crypto](https://developers.cloudflare.com/workers/runtime-apis/web-crypto/) | Candidate cryptographic primitives from approved architecture |
| S13 | [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) | Daily free neuron budget; model eligibility recheck required |

---

**Database Design v1.0:** Pending owner approval.  
**Live feasibility, security and release validation:** Pending/blocked as described.  
**Development or paid services:** Not authorized.

**End of document.**
