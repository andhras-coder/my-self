# MySelf AI — API Design Document

**Version:** 1.0 | **Date:** 31 December 2026 (IST) | **Status:** Prepared for owner approval  
**Product:** MySelf AI — personal knowledge assistant and secure document vault  
**Audience:** Product owner, frontend/backend implementer, security reviewer and QA  
**Companion contract:** `MySelf_AI_OpenAPI_v1.0.yaml` (OpenAPI 3.1.1)

> Design baseline only. The PRD, System Design Architecture and Database Design v1.0 are approved. This document and its OpenAPI companion define proposed API behavior, not implemented or deployed services. No account, paid service, infrastructure, real identity data or application development is authorized by this deliverable.

## 1. Purpose, inputs and design decisions

The API connects the responsive web application to approved, isolated data and policy services without relaxing the existing privacy requirements. It supports public questions about the owner, password-only owner access, expiring Restricted sharing, document management, browser-local processing, persistent owner memory, reviewed public knowledge, local document creation, safe resource controls and encrypted backup/manual recovery.

Normative inputs: `MySelf_AI_PRD_v1.0.md`, `MySelf_AI_System_Design_Architecture_v1.0.md`, `MySelf_AI_Database_Design_v1.0.md`. These documents remain authoritative on product policy, architecture and storage. This document specifies the HTTP contract; the companion YAML is normative for paths, methods, wire shapes, enums, required headers, parameter bounds and declared response types. Behavioral rules below are required even when JSON Schema cannot enforce them. Resolve conflicts through owner-approved revision, not by silently widening access or capacity.

API-specific proposals requiring review: three isolated illustrative origins; envelope and path naming; explicit client-driven operation advancement; smaller paginated transfer units; server-signed revision/cursor contract; browser-local free-text routing; typed backup descriptor protocol; design-only proof gates. These are not requests to change the approved stack or add services. No REST endpoint exists for arbitrary private remote AI, public file upload, password reset by strangers, public original downloads, public generation, multi-owner accounts, bulk plaintext database dump, or public history.

## 2. API topology and trust boundaries

| Origin (illustrative, reserved, not provisioned) | Intended surfaces | Permitted dependencies |
|---|---|---|
| `https://public.example.invalid/api/v1` | Public UI and public API | Public Worker, PUBLIC_DB, approved public Workers AI only |
| `https://owner.example.invalid/api/v1` | Owner login, dashboard, owner/recovery workflows | Owner Worker, CONTROL_DB, current authorized VAULT_A/B, PUBLIC_DB via approved control workflow; fixed-owner Firebase password authentication; a bounded public-only AI path |
| `https://restricted.example.invalid/api/v1` | Restricted link redemption, scoped content and download | Restricted Worker, CONTROL_DB and authorized current vault; optional safe public facts from public origin via separately reviewed UI flow; no confidential AI calls |

Actual hostnames must be selected during authorized free deployment and tested for origin separation, host-only cookies and CSP. No cross-origin credential sharing. Each UI and its own API are same-origin; other origins may use only deliberately approved anonymous public data access, never credentials. If direct public cross-origin access is unavailable, link to public UI rather than weaken CORS. The public Worker has no vault/control bindings or owner secrets. Owner public-only query route accepts the same closed public-topic contract as anonymous, with its own quota. No route proxies arbitrary prompt text.

```mermaid
flowchart LR
  P[Public browser: local question matching] --> PA[Public API]
  PA --> PD[(Public projection only)]
  PA --> AI[Approved public AI]
  O[Owner browser: local OCR RAG generation] --> OA[Owner API]
  R[Restricted browser: local scoped processing] --> RA[Restricted API]
  OA --> C[(Control authority)]
  RA --> C
  OA --> V[(Active encrypted vault)]
  RA --> V
  OA --> B[(Inactive restore vault)]
  OA --> PD
  OA --> F[Fixed-owner password auth]
```

Confidential OCR, embeddings, RAG, prompt construction and document generation run inside the authorized browser with vetted local assets. Encrypted storage and authorized transfer roles do not make Workers or cloud storage end-to-end encrypted against a compromised operator/runtime: the authorized server decrypts bounded content and reencrypts storage. Raw private queries and documents are never sent to any external AI model. Owner explicitly saved conversation text and source content may traverse the authorized owner storage API over TLS; that is storage, not AI inference. Raw visitor/restricted prompt text, private browsing context and visitor-derived embeddings are not persisted or transmitted to public AI. Public browser maps input locally to reviewed topic IDs, with local clarify/unknown fallback when no safe mapping exists.

## 3. Protocol conventions

- HTTPS only, UTF-8 JSON for structured data, `application/octet-stream` for exact binary chunks (no multipart or data URLs), RFC 9457 `application/problem+json` for failures. Version prefix `/api/v1`; YAML paths are relative to the origin base. Never put names, passwords, tokens, file text or free-form search queries in path/query strings. Use opaque identifiers, UTC timestamps, decimal MB for product caps, integers for bytes and revisions; strong quoted ETags are opaque. Accept only declared properties/enums and reject unexpected fields. JSON object limits do not replace byte or work limits.
- Default list size 10, maximum 25; server may return fewer within response byte/cost budget. Cursor opaque and authenticated against principal, route, filters, generation and stable keyset sort; cursor is not authorization. Invalid or stale cursor fails safely; restart list on revision changes. Null/absent nextCursor means no next page per the schema. Decrypt only authorized bounded page; owner searches/filtering over retrieved authorized metadata within browser. Never return aggregate count or IDs to anonymous/restricted users outside their scope.
- Proposed bounded request body: structured JSON up to 128 KiB encoded, individual confidential text fields no more than 32,768 UTF-8 bytes (or lower schema maximum), ordinary response page subject to same conservative budget; binary chunks individually no more than 262,144 bytes. Larger backup logical records handled using binary parts, never one huge JSON parse. Model-specific embeddings dimensions/format checked independently; metadata lengths, normalized characters and exact byte sizes checked server-side. Reject oversized/malformed inputs early; stream/read only bounded amount, including missing or falsely declared Content-Length. Limits are candidate defaults pending device/Worker CPU testing; no silent reduction in approved original target.
- `X-Request-ID` generated by server, opaque correlation identifier (never caller secrets), returned for success/error. `Cache-Control: no-store` on all API responses; don't cache authenticated content, prompts, tokens or model outputs in CDN/service workers. Safe static assets may be cached with digest pinning; public topic catalogs fetched fresh and epoch checked. Use `Referrer-Policy: no-referrer`, restrictive CSP, frame-ancestors none, nosniff, safe attachment disposition, no external analytics or unsanitized rendering; never render uploaded HTML/scripts inline. No automatic open of unsafe originals.
- Every cookie-authenticated mutation requires same-origin check, session-bound `X-CSRF-Token` (except initial login/redeem without a session, which still require exact Origin and same-origin JSON), and appropriate role/scope. Read endpoints also validate session/current policy; no state-changing GET. Reject unexpected content type/method/origin; no wildcard credentialed CORS. CSRF token derived with separate server secret from session binding, rotated/invalidated with session; do not store raw cookie or token in DB/logs.
- `Idempotency-Key`: random 16–128 URL-safe characters supplied once per logical mutation where YAML requires it. Scope to current owner, operation, route, generation and canonical intent hash. Same key/same request returns same safe outcome/operation reference; same key/different request: 409. Never replay a cookie, password or share secret from a journal. Login rate limits are independent. Chunk PUT is intrinsically idempotent by upload ID/index/exact bytes; conflicting duplicate fails, not overwrite. No indefinite dedupe promise after bounded journal retention. For uncertain outcome reauthenticate and inspect status before retry; do not blindly repeat an irreversible action.
- `If-Match` exact strong ETag required on declared edits/withdrawals/restore activation. Compare expected current resource/operation review revision after authorization inside mutation fence; missing 428; mismatch 412; refresh and review, never force update. Do not confuse integer policyRevision with HTTP ETag. `X-Confirm-Action` declared literal on high-impact commands, after visible consequences and explicit user action; it is not a second authentication factor.
- 200 read or bounded completed action; 201 new reservation/resource created (not a committed original or published fact unless explicitly stated); 202 accepted and not confirmed complete; 204 completed, empty body. Responses have explicit schemas, no universal wrapper. 202 includes Operation or BackupJob with operationId; inspect exact status before UI success. No unverified streaming model text.

## 4. Authentication, authorization and sessions

| Principal | Authentication | Allowed data/actions |
|---|---|---|
| Anonymous | None | Public status, reviewed topic catalog and bounded public answers only |
| Owner | Fixed Firebase UID + password; server verifies provider token/UID and mints opaque application session | Owner UI and explicit operations with fresh policy checks, including Private originals |
| Restricted | Redeemed owner-created grant + opaque grant session | Exact version/revision and action listed in valid grant, only Restricted non-identity resources |
| Service | Internal deployment bindings and least privilege | Explicit internal responsibilities only; no client-accessible service-key route |

Owner logs in through owner API (no user-selectable UID or public signup); credentials transmitted only to authorized authentication flow, never stored or exposed to AI. Generic credential failure; provider enforcement of no unauthorized user creation and account recovery pending FG-05. Proposed 15-character new-password minimum, session idle 30 minutes, absolute 8 hours, enforce approved revocation epoch; secure configurable limits remain subject to security testing. `__Host-mys_owner` and `__Host-mys_grant`: opaque high-entropy host-only cookie, Secure, HttpOnly, SameSite=Strict, Path=/, no Domain; never put in browser localStorage, URLs, backups or logs. Store only digests and expiry in Control. Login response includes non-secret session information and CSRF token, not a bearer token. Revoke logout and all sessions server-side; password change verifies current password, invalidates old sessions; owner must sign in again. Recovery policy endpoint is non-sensitive documentation only, no unauthenticated reset. Definitive recovery process pending provider/security gate.

Grant links contain a random high-entropy redemption secret in URL fragment, not normal query/path. Browser clears fragment immediately after reading; POST redeem secret over TLS on restricted origin. Persist grant secret digest only; token returned once at creation, never read/list/replay. An uncertain create response requires list/revoke and create a fresh grant; do not reissue raw token. Link may be redeemed while valid; rate-limit redemption, mint a short-lived grant session bound to its original grant and effective expiry, including default 24h/max 7d (validate against current server time). Forwarding while valid may let someone else redeem; already delivered copies cannot be recalled. Owner can revoke without re-entering password. No grant can authorize identity-locked data, private data, public originals, owner memory or admin. Only explicit `VIEW_CONTENT` and/or `DOWNLOAD_ORIGINAL`; service enforces the approved resource-kind/action pairing (KNOWLEDGE: VIEW_CONTENT; DOCUMENT: DOWNLOAD_ORIGINAL). VIEW_CONTENT does not imply original download. Restricted unapproved derivatives unavailable even if original scope is granted. Public approval never implies original download.

| Authorization check (every access; recheck before delivery/commit) | Deny condition |
|---|---|
| Correct route origin and session/role | Wrong cookie host, absent/expired/revoked, role mismatch |
| Control state and active generation | Restore/fence/ambiguous pointer or unavailable authority |
| Authoritative policy row | Missing, blocked/deleted/quarantined, stale version or policy revision |
| Grant if restricted | Expiry/revocation, session/grant mismatch, scope/action mismatch, identity lock |
| Dependent sources/approval | Withdrawn, stale, deleted, non-current or unreviewed derived data |
| Storage integrity and quota | Authentication tag/hash/manifest failure, cap exhaustion, unsafe input |

Owner 401 on absent session; Restricted 404 for invalid grant, missing or inaccessible target (same safe response), not an existence oracle. CSRF/origin errors may return 403 before lookup. Permission checked before fetching/decrypting protected data; refresh immediately before returning response, including each chunk and context validation. An authorized user may retain information already delivered; no API can undo screenshots, copied files or old backups. A valid owner session is sufficient for Aadhaar/PAN; no OTP, MFA or step-up password on download as approved.

## 5. Public chat, knowledge and local inference

Public sequence: fetch safe status and reviewed catalog (topic revisions, safe canonical labels/questions and approved label embeddings where model approved). Match raw user question locally in Telugu/English or mixed language, use safe keyword intent or vetted local model; low confidence/ambiguous returns local clarify or unknown, never forward raw text. Send up to the declared approved references plus catalog revision and selected output language. Server rejects unknown fields, invalid/stale refs, non-allowlisted topic IDs or stale catalog; claims only from current approved exact excerpt and public fact references. Re-read public epoch/revisions after AI inference; if changed, suppress entire answer, return safe retry/unknown; output validation enforces grounded evidence and no prohibited identifiers. Model receives approved canonical questions and reviewed excerpts only; guard against prompt injection in approved content and answer. Public AI quality/semantic matching is not asserted verified. No transcripts, visitor embeddings, chat IDs or free-text server logging; budget/audit metadata only. Public response outcomes ANSWERED, UNKNOWN, CONFLICT, CLARIFY; answered requires evidence, conflict/unknown honest. No answer from private memory or raw files.

Example (illustrative identifiers, not real data):

```http
POST /api/v1/public/answers
Content-Type: application/json

{"catalogRevision":"\"catalog-r1\"","topics":[{"topicId":"example_topic_0001","topicRevisionId":"example_topic_rev_01"}],"language":"en"}
```

```json
{"outcome":"UNKNOWN","language":"en","answer":"I do not have approved information about that topic.","evidence":[],"catalogRevision":"\"catalog-r1\""}
```

If visitor asks for PAN, unknown/private intent locally declines, with no request that reveals whether a PAN exists. Owner public path is intentionally public-only even for owner. Restricted local UI may separately present ordinary public information; never combine it with scoped content for remote AI processing.

Private/restricted sequence: owner lists authorized knowledge/doc metadata, chooses local retrieval (bounded content pages and approved embedding model); restricted browser only obtains grant-scoped material. Compute intent, search, query vector, retrieval and grounded answer locally. Before displaying result or committing derived data, validate exact source refs through context validation; if denied/stale, discard affected context and regenerate or abstain. Verify source and policy again for each server-stored derivative. Model asset catalog must list version, approved state, digest, compatible dimensions and allowlisted static source; only approved model/version may run. Model calls use offline workers with no arbitrary network, CSP/no telemetry; verified local browser assets do not authorize use of raw private text by an external inference provider. Failed device/model/quality check blocks inference rather than remote fallback; manual lookup/download remains independent. Browser memory is best-effort cleared at logout, expiry or revocation detection (no recall guarantee). Restricted sessions remain ephemeral; never use owner memory endpoints. Visitor chat context held only in tab memory, cleared at closure or proposed 30-minute idle expiry. No API named private/chat/completions; this is deliberate.

## 6. Original document transfer and chat delivery

Accepted original families: PDF, JPEG, PNG, DOCX, XLSX, TXT (extensions/MIME and magic bytes validated as feasible). Reject legacy unsupported formats, active macros/scripts, unsafe containers, malformed/password-protected content where safe validation impossible; no server-side arbitrary parsing or OCR. Quarantine blocks serving until safe validation; failed local extraction alone does not delete an otherwise safe original. Aadhaar/PAN and equivalent identity records are permanently identity-locked Private; default all ingestion Private, explicit classification change separate.

```mermaid
sequenceDiagram
  actor O as Owner browser
  participant API as Owner API
  participant C as Control
  participant V as Active vault
  O->>API: POST uploads (metadata, expected bytes)
  API->>C: Atomically reserve count, logical and physical bytes
  API-->>O: 201 UploadSession
  loop bounded binary chunks
    O->>API: PUT chunks/index + SHA256
    API->>C: Check session, reservation, fence, exact size
    API->>V: Authenticate/encrypt and store chunk
    API-->>O: 200 ChunkReceipt
  end
  O->>API: POST finalize (whole hash, chunk count)
  API->>V: Verify manifest and actual data incrementally
  API->>C: Fenced authoritative version/ledger commit
  API-->>O: 202 Operation
  O->>API: GET status / authorized advance
  API-->>O: DONE only if commit verified
```

1. `POST /owner/uploads` reserves logical original quota, staging and safe physical estimate, returns upload and operation IDs. Replacement targets exact current metadata ETag, keeps previously valid original until new atomic pointer commit unless policy must block; hold actual new staging and positive logical delta. Generated artifact upload uses distinct draft route, quota and type, then same common chunk endpoints. Client metadata aliases are owner-private; no search term in URL.
2. Chunk index zero-based, chunkSize 262,144; maximum original size 10,000,000 decimal bytes, therefore 39 chunks. Nonfinal size exactly chunkSize, last exact remainder; only indices below recorded chunkCount. Require `X-Chunk-SHA256` of exact plaintext transmitted; server independently verifies length, hash and position. A duplicate same bytes is safe; conflicting chunk index 409. Encrypt at rest with approved per-object key and per-chunk authenticated encryption, unique nonces and AAD binding identity/generation/version/index; never return encryption keys or raw storage references.
3. Finalize demands client whole file SHA-256 and declared chunk count, but derives own actual digest/manifest and verifies each chunk; no trusting client hash. Incremental bounded verification only, no assumption that 10 MB crypto/hash fits one Worker CPU budget. If independent hash/manifest proof not possible under free runtime, block file readiness pending feasibility. Stage remains inaccessible until verified and authoritative Control pointer/ledger/journal completed; reconcile uncertainty fail closed. Resume status with GET upload; proposed 24h staging/reservation expiry; cancel/expiry marks inaccessible and releases holds only after proven cleanup. Never silently substitute old version when requested new not committed.
4. Chat attachment resolution happens using local alias/name/type search from owner list. Example "send my PAN" → exact identity document match or clarify when ambiguous; GET document then current version manifest; authorized downloads are binary chunk requests under same owner session. No password reentry, no invented document, no public object URL.
5. Manifest includes exact byte size, filename, MIME, hash, chunk size/count and original version/policy revision; optional per-chunk digest list when verified. Check fresh session/generation/resource/current version/scope and integrity at every chunk response. Return `application/octet-stream` no-store. Browser assembles exact bytes, verifies byte size and whole digest before enabling download in chat; safe filename with correct extension; revoke object URL afterward. If a later chunk is denied or corrupt discard partial assembly, never present as complete. No range access bypass, no long-lived signed download link. Already delivered bytes cannot be recalled. Generated file downloads use separate artifact routes and user-visible GENERATED label.
6. Metadata edit, classification, replacement and delete are version-bound. When reducing access, commit logical deny, disable affected public projection with gate and invalidate old grants/derived data before confirmed success; ambiguous state blocks serving. Physical deletion asynchronous subject to approved retention/provider history. No success message for mere acceptance.

Illustrative reservation body:

```json
{
  "metadata":{"filename":"example.pdf","displayLabel":"Example certificate","aliases":["certificate"]},
  "mediaType":"application/pdf","byteSize":10000000,"identityDocument":false
}
```

Headers: session cookie, X-CSRF-Token, Idempotency-Key. Chunk PUT includes binary Content-Type and hash; finalize body `{"wholeSha256":"<64 lowercase hex digits>","chunkCount":39}` (placeholder, replace with actual hash). A 202 is not proof upload complete.

## 7. OCR, manual knowledge, approval and reindexing

Manual facts POST is Private by default: validate text, source references and exact policy state, store encrypted version; if safe, deterministic bounded single-chunk retrieval may be created without external AI. Processing job captures authorized parent document/version, target generation, classification and current stage. Original can be downloaded independently. Browser parses readable files or OCR scanned images/PDF, no macros/embedded scripts or active external references; use vetted local parsers, bounded pages/decompression/memory/time, report low-confidence and failures. Local approved embedding optional; verify model ID/dimensions and finite F32LE values, normalized as model requires. Explicit approval of exact derived content required before eligible use; private owner review is distinct from public publication.

Client declares bounded stage plan (expected bytes, counts, model), server reserves actual derivative/physical headroom; send text binary parts and bounded JSON knowledge chunks with exact ordinal, source locator and optional vector. Validate source and processing version on every call, keep sealed in staging. Finish only after count, source refs, actual bytes, digests/manifest and policy match. Job status PENDING, PROCESSING, REVIEW_REQUIRED, READY, FAILED, BLOCKED, CANCELLED. Review exact candidate, reject/correct/retry without duplicating original. Old source version changes invalidate in-flight stage and outdated derivatives. Unsupported browser model/OCR marks BLOCKED, not cloud fallback. Review required even when processing finishes; no public projection automatically created. Stale evidence cannot remain retrievable. No user-controlled raw SQL, embedding service, OCR upload to external model or shared vector namespace.

Public publication workflow: owner selects exact existing knowledge version and creates approval candidate containing reviewed safe excerpt, safe source label and precise safe public topic revision association — not original file, raw OCR, metadata or identity identifiers. Review again and explicitly publish. Only safe projection reaches PUBLIC_DB; public topic labels/questions and optional label-only vectors independently reviewed. Gate public retrieval while publication/withdrawal changes related revisions. Control journal serializes cross-DB mutation, fresh epoch/revision validation before answer; inconsistent public projection paused. Any reclassify/delete/replace/withdraw deactivates obsolete public projection and grants before successful completion. No public identity content; safe separately authored fact may be published only after independent scrutiny and classification rules, not derived identity identifiers. Never send private facts to public AI to decide if safe. Grant access requires eligible Restricted resource and approved content as applicable.

## 8. Owner conversations and generated documents

Owner may create thread, list/message retrieval, append unique expected sequence, and save derived memory with exact source dependencies; all encrypted storage, bounded pagination and quota. Message roles are OWNER or ASSISTANT labels, not authority; never call external private inference. Revalidate sources before saving/using memory and persisted generated drafts; deleted/reclassified source invalidates dependent retrieval and artifacts as prescribed by DB design. Delete thread removes messages and derivative memory logically before cleanup; clear all requires explicit confirmation. No public or restricted transcript persistence. Source-dependency validation does not prove user-authored text true, so local answer distinguishes uncertainty.

Generate resume, letter, personal report in authorized local browser only; source-grounded draft, mark unknown fields/placeholders and clarify rather than invent. Owner reviews exact draft version; local TXT/PDF/DOCX export, bytes need not reach server if not retained. Optional POST draft and review, then artifact-upload reservation for reviewed draft and format, common upload/finalize. Saved draft/artifact remains Private, distinct from original, separate quota; no automatic email/send, no official ID forgery. Owner may list/delete retained drafts/artifacts. Check reviewed text and source freshness before local delivery, artifact save and download; blocked on stale reviews. Local export correctness (Telugu font rendering, supported Word/PDF readers) pending FG-09.

## 9. Operation state machine, ordering and failure semantics

```mermaid
stateDiagram-v2
  [*] --> PENDING
  PENDING --> RUNNING
  RUNNING --> DONE: all durable effects verified
  RUNNING --> RECONCILE: uncertain cross-store result
  RECONCILE --> RUNNING: safe next step
  RECONCILE --> DONE: proof of commit
  RECONCILE --> FAILED: proof of safe rollback or deny
  RUNNING --> FAILED: confirmed failure and safe state
  PENDING --> CANCELLED: authorized cancellation
  RUNNING --> CANCELLED: safe cancellation
```

Control is authoritative for generation, active slot, resources, policy revisions, grants/sessions, reservations, operation and mutation fence. D1 transaction/batch applies within **one** DB only; no atomic cross-database transaction assumption. Claim durable serialized fence, validate generation/version/revision/session, use idempotent local substeps, verify participants, recheck authority, commit journal and resource/ledger pointers; deny if uncertain. Public gate/pointer invalidation is part of cross-store protocol. Do not unlock solely because lease elapsed if outcome ambiguous. After successful deny, physical cleanup can continue without serving obsolete bytes.

Operations expose status, safe kind/result reference, updatedAt, optional safe error and suggested poll delay. GET status is read-only; explicit POST advance executes a single bounded authorized next journal phase, not a generic command and not an unbounded server job. Active browser can advance/poll with backoff (initial ~0.5–2s, grow to 30s or Retry-After), stop on closed tab/terminal result; later owner may resume. No always-on processing worker/laptop assumed: passive pending state can remain until resumed or a separately verified free cleanup schedule. Background scheduling/CPU feasibility must be measured. 202 accepted, RUNNING/RECONCILE remain pending; DONE only when authoritative committed effects verified. Failed/cancelled are not success; never re-activate stale data during retry. If grant revoke/delete/withdraw cannot commit current access deny, do not say “revoked/deleted/withdrawn”; safe fail closed during ambiguity and status reflects pending/blocked. Once successful, later checks deny immediately, not previously delivered data.

Example operation status:

```json
{"operationId":"example_operation_01","status":"RECONCILE","kind":"ORIGINAL_FINALIZE","updatedAt":"2026-12-31T09:00:00Z","pollAfterMs":2000}
```

Operation kinds/error codes are safe server-owned values; never trust user input as a command. Owner only may inspect/advance own current authorized operation. After restore activation current cookie becomes invalid; re-login and inspect fresh generation state without relying on prior cookie or old operation replay.

## 10. Resource controls and rate limiting

| Resource | Approved baseline / proposed guard |
|---|---|
| Current managed originals | 100, 10,000,000 bytes per original, 250,000,000 original bytes total |
| Staged upload / replacement | 25 MB aggregate soft staging; physical holds include old versions and overhead, not just logical originals |
| Encrypted confidential derivatives, metadata, owner memory | 40 MB soft per vault |
| Retained generated drafts & artifacts | 30 MB soft per vault, separate from original capacity |
| Vault physical usage | 400 MB soft per slot, includes headroom and staged/retired pages |
| Control/public DB | 30 MB soft each |
| Public dynamic requests | Proposed initial 500/day, 10 eligible requests/minute per client; additional concurrency/abuse controls pending runtime proof |
| Public AI | Proposed 4,000 neurons/day and 80 eligible requests initial, conservative 50-neuron hold adjustable only against actual verified model cost |
| Owner public-only AI / publication | Proposed 2,000 / 1,000 neurons/day; 3,000 unallocated platform headroom, not a provider-reserved entitlement |
| Per chunk | Maximum 262,144 exact binary bytes (39 for 10 MB), bounded per request; model/parser work independently budgeted |

Retain approved targets and conservative platform guards; availability depends on shared free provider limits, actual D1 bytes/rows, Auth usage and Workers CPU. Check atomic admission using actual bytes+holds, generation and physical usage; hold before AI call, debit conservative usage and reconcile unknown outcome, no double invocation. If limits approach, pause public AI before owner access, deny surplus requests without paid fallback; provider-wide quotas may also affect owner access (priority best effort, not guarantee). Public status only safe availability, no private quotas; owner usage shows measured vs estimated values, freshness, pauses and recovery guidance. Resume only after explicit owner/verified safe conditions. 429 with safe Retry-After where known (rate/neuron window); durable original-capacity conflict 409; 503 for unknown authority/blocked provider or feature. Per-route login/redeem throttling, owner request budgets and public abuse controls validated synthetic only; no raw IP in application logs, bounded privacy-safe throttle keys when necessary. No paid upgrade, auto overage or service authorization.

## 11. Backup and manual restore API

Owner-only and gated. Package assembled and encrypted locally with separate recovery secret and reviewed authenticated encryption/KDF (fresh salts/nonces, protected header/manifest, algorithm/version metadata); secret is never transmitted, stored by server or logged. Format revision 1 proposed; exact crypto framing, KDF parameters, browser compatibility, key custody and bounded verification require FG-08, no readiness claimed. No direct database dump, provider credentials, raw sessions/cookies, keys, grants/secrets, visitor chats, usage telemetry or provider config in backup. Include intended recoverable originals, safe metadata, facts and history, owner threads/memory/drafts/artifacts. Rebuild local indexes after restore; historical approvals restored only inactive, never live public state.

| Record kind | Encoding / logical schema in YAML |
|---|---|
| DOCUMENT_META | LOGICAL_JSON / BackupDocumentMeta |
| ORIGINAL_BYTES | BINARY / exact original bytes associated with document meta |
| KNOWLEDGE_FACT | LOGICAL_JSON / BackupKnowledgeFact |
| PUBLICATION_HISTORY | LOGICAL_JSON / BackupPublicationHistory (inactive) |
| CONVERSATION_THREAD | LOGICAL_JSON / BackupThread |
| CONVERSATION_MESSAGE | LOGICAL_JSON / BackupMessage |
| MEMORY_ITEM | LOGICAL_JSON / BackupMemory |
| GENERATION_DRAFT | LOGICAL_JSON / BackupDraft |
| GENERATED_FILE_META | LOGICAL_JSON / BackupArtifactMeta |
| GENERATED_FILE_BYTES | BINARY / exact generated file bytes, distinct from originals |

Logical record bytes = UTF-8 strict JSON for typed records and exact binary for files; reject duplicate keys, unknown fields, invalid schema, unsafe names, malformed encodings. JSON metadata must be bounded by API byte/cost budget and type-specific caps; if a record cannot be validated within bounded server steps, block rather than parse unbounded data. Each descriptor defines recordId, ordinal, kind, byteSize, encoding, sha256 and partCount. Proposed deterministic inventoryRoot: SHA-256 of concatenation of descriptor fields in ascending ordinal, each field UTF-8 with a 4-byte unsigned big-endian byte-length prefix; field order recordId, ordinal (base-10 digits), kind, byteSize (digits), encoding, lowercase sha256, partCount (digits). Prefix ASCII `MYSELF-BACKUP-INVENTORY-V1` plus one zero byte before descriptors. No delimiter ambiguity, IDs unique, ordinals contiguous zero-based, exact field canonicalization; totalPlainBytes equals sum, recordCount exact, originalCount/originalBytes independently recomputed. Empty inventory allowed after explicit review and verified counts. 100,000 descriptor/400 MB logical maximum are preliminary upper protocol bounds, not an entitlement: tighter real budgets apply. Each record <= 10 MB, parts 262,144 max, final part exact remainder. Verify root, part and record hashes independently; hashes are not authentication/encryption by themselves. Package authenticated manifest binds version and inventoryRoot. Export and restore typed record relationships and source dependencies must be validated, including binary association, exact IDs, no duplicates, no private policy weakening.

**Export:** start job with explicit encrypted export confirmation; take consistent versioned snapshot or freeze writes. Poll/advance operation; fetch stable inventory and paginated ordered descriptors, retrieve each bounded authorized part. Browser verifies hashes and encrypts local package incrementally; no unencrypted bulk download, never transmit recovery secret. Complete confirms encrypted package created, releases verified freeze. Does not prove owner retained a usable backup. Cancel/expiry safe cleanup and release only when consistency proven.

**Restore:** browser decrypts and authenticates package locally with owner recovery secret, validates inventory. Start restore with inventory root/counters and explicit confirmation. Control enters safe restore state, closes conflicting access, pauses public projections and freezes active writes; stage in inactive A/B slot under fresh generation and fresh encryption. Register each descriptor (package recordId), response recordHandle; restore record path parameter named recordId refers to **server-issued recordHandle**, not package logical recordId. Upload exact parts and finalize record, independently verify SHA and part count. Server validates all record types/relationships/source revisions, identity policy, content hashes, actual quota and physical usage, no grants or live approvals, inventoryRoot/counts and consistent staged map. A forged client acknowledgement is insufficient. Review paginated recovered resources, especially previously deleted content, identity classes and restored sources. If deleted-content history cannot be proven sufficiently, conservatively flag uncertain records for owner review; block activation if safe review cannot be supported. Explicit owner activation includes root, review ETag and acknowledgement (including recovered previously deleted records); no active switch without verified review and checked current fence. Atomic Control pointer + generation + auth epoch change only after all participants safe; public disabled/new approval required, old sessions/grants revoked, old slot never served; re-login. Old data cleanup after safe validation. No automatic rollback that resurrects an old policy. Before switch failure leaves active pointer unchanged, safe paused state until verified reopening; uncertain after switch reconciles before serving. Client cancellation only pre-commit when safe, not undo. If durable typed inventory/stage/journal cannot be implemented within approved schema and free runtime, restore remains BLOCKED; propose explicit DB schema revision before development rather than silently add tables.

```mermaid
sequenceDiagram
  actor O as Owner browser
  participant C as Control API
  participant A as Active vault
  participant B as Inactive vault
  participant P as Public DB
  O->>C: Create export
  C->>A: Stable snapshot
  A-->>O: Authorized bounded records
  O->>O: Verify and encrypt local backup
  O->>C: Complete export
  O->>O: Later authenticate/decrypt package locally
  O->>C: Start restore with inventory
  C->>P: Pause old public projection
  C->>A: Freeze writes
  O->>B: Via authorized API, staged bounded parts
  C->>B: Verify inventory, schema, graph, capacity
  C-->>O: Review staged recovery
  O->>C: Explicit activation with review revision
  C->>C: Switch pointer and auth epoch safely
  C-->>O: Re-login; public sharing disabled
```

## 12. Error contract

All failure bodies use the RFC 9457-compatible Problem schema; application codes are stable, uppercase safe strings. No raw parser errors, SQL, stack traces, hashes, filenames, private existence, credentials or raw input in detail, violations or logging. Public safe feedback never reveals owner internal status; restricted missing/forbidden target returns indistinguishable 404. 401 login generic. Retry only explicitly retryable, and respect idempotency and operation status.

| HTTP | Representative safe application codes | Client behavior |
|---|---|---|
| 400 | BAD_REQUEST, INVALID_CURSOR | Correct shape or restart list |
| 401 | AUTH_REQUIRED, INVALID_CREDENTIALS | Owner login, no identity hint |
| 403 | ORIGIN_DENIED, CSRF_INVALID, ACTION_DENIED | Stop, refresh session if applicable; never bypass |
| 404 | RESOURCE_UNAVAILABLE | Generic Restricted failure; owner safe unavailable |
| 409 | QUOTA_EXCEEDED, IDEMPOTENCY_CONFLICT, CHUNK_CONFLICT, STATE_CONFLICT, STALE_CATALOG | Refresh/review status or free permitted capacity |
| 412 | REVISION_MISMATCH | Refetch ETag and review |
| 413 | PAYLOAD_TOO_LARGE | Reject; split only supported chunked resource, never evade file cap |
| 415 | UNSUPPORTED_MEDIA_TYPE | Choose supported content |
| 422 | VALIDATION_FAILED, INTEGRITY_FAILED, MODEL_MISMATCH | Correct input or stop unsafe download |
| 428 | PRECONDITION_REQUIRED | Retrieve current ETag and review |
| 429 | RATE_LIMITED, AI_BUDGET_EXHAUSTED | Backoff / Retry-After, no provider bypass |
| 500 | INTERNAL_ERROR | Safe non-sensitive failure; reconcile uncertain mutation |
| 503 | FEATURE_BLOCKED, AUTHORITY_UNAVAILABLE, PUBLIC_PAUSED | Wait or owner manual action; no paid or unsafe fallback |

Example illustrative response:

```http
HTTP/1.1 404 Not Found
Content-Type: application/problem+json
Cache-Control: no-store
X-Request-ID: example_request_0001

{"type":"about:blank","title":"Not Found","status":404,"code":"RESOURCE_UNAVAILABLE","detail":"This resource is unavailable.","requestId":"example_request_0001","retryable":false}
```

For about:blank, use the status-standard title; custom problem types may instead designate stable safe type URI. Retry-After in seconds where known. No UI promise of success from 202. Audit only safe event/time/principal role/outcome/request ID and permitted resource IDs on owner surface; retention bounded as approved DB design (proposed 30 days for audit/aggregate usage; login counters hours to one day maximum), no prompt or payload, no grant secrets, no raw visitor IP/transcript. Logs must exclude URL fragments, cookies, Authorization, body and credential headers.

## 13. Complete endpoint registry

All routes below use their respective origin and `/api/v1` prefix from section 2. Schemas, query/path parameters, required preconditions and error responses are enumerated in the companion YAML. “Owner + CSRF”/“Restricted + CSRF” includes a current cookie session, “Anonymous” includes exact origin checks for login/redeem. The table lists primary successful response only, with status and schema; transport and authorization rules above apply to all. Binary chunks are raw bytes. “—” means no JSON request body. Operation entries are not independent data resources; they refer to the approved journal/fences.

**Contract coverage:** 112 operations across 92 distinct paths; 123 named schemas.

### 13.1 Public

| Method and path | Access | Request → primary response | Purpose / PRD |
|---|---|---|---|
| `GET /public/status` | Anonymous | — → 200 `PublicStatus` | Get safe public availability; FR-008, FR-013, FR-063–064 |
| `GET /public/topics` | Anonymous | — → 200 `PublicCatalog` | List currently approved topic catalog; FR-008–010, FR-018, FR-022–023 |
| `POST /public/answers` | Anonymous | `PublicQuestion` → 200 `PublicAnswer` | Generate public-only grounded answer; FR-008–013, FR-018, FR-022–023, FR-063–064 |

### 13.2 Owner Auth

| Method and path | Access | Request → primary response | Purpose / PRD |
|---|---|---|---|
| `POST /owner/auth/login` | Anonymous | `LoginRequest` → 200 `OwnerSession` | Password-only owner sign-in; FR-001–002, FR-007 |
| `GET /owner/auth/session` | Owner session | — → 200 `OwnerSession` | Read valid owner session status; FR-002–003, FR-006 |
| `POST /owner/auth/logout` | Owner + CSRF | — → 204 `none` | Revoke current owner session; FR-002 |
| `POST /owner/auth/sessions/revoke-all` | Owner + CSRF | — → 204 `none` | Revoke all app sessions; FR-002, FR-007 |
| `POST /owner/auth/password/change` | Owner + CSRF | `PasswordChange` → 204 `none` | Change owner password and revoke sessions; FR-002, FR-007 |
| `GET /owner/auth/recovery-policy` | Anonymous | — → 200 `RecoveryPolicy` | Read generic secure recovery help; FR-007 |

### 13.3 Owner Public

| Method and path | Access | Request → primary response | Purpose / PRD |
|---|---|---|---|
| `POST /owner/public/answers` | Owner + CSRF | `PublicQuestion` → 200 `PublicAnswer` | Ask an approved public topic using owner allocation; FR-009, FR-014, FR-019, FR-063–064 |

### 13.4 Owner Vault

| Method and path | Access | Request → primary response | Purpose / PRD |
|---|---|---|---|
| `GET /owner/documents` | Owner session | — → 200 `DocumentPage` | List active owner original metadata; FR-026–028, FR-053 |
| `GET /owner/documents/{documentId}` | Owner session | — → 200 `Document` | Read current owner document metadata; FR-028, FR-032, FR-053 |
| `POST /owner/uploads` | Owner + CSRF | `OriginalUploadRequest` → 201 `UploadSession` | Reserve new original upload; FR-026–027, FR-032–033, FR-039, FR-066 |
| `POST /owner/documents/{documentId}/replacement-uploads` | Owner + CSRF | `OriginalUploadRequest` → 201 `UploadSession` | Reserve immutable replacement version; FR-026–029, FR-032–033 |
| `GET /owner/uploads/{uploadId}` | Owner session | — → 200 `UploadSession` | Read authorized upload progress; FR-027, FR-038, FR-066 |
| `PUT /owner/uploads/{uploadId}/chunks/{chunkIndex}` | Owner + CSRF | `binary chunk` → 200 `ChunkReceipt` | Upload one bounded binary chunk; FR-026–027, FR-033, FR-066 |
| `POST /owner/uploads/{uploadId}/finalize` | Owner + CSRF | `UploadFinalize` → 202 `Operation` | Request integrity verification and commit; FR-024, FR-026–033, FR-036–037 |
| `DELETE /owner/uploads/{uploadId}` | Owner + CSRF | — → 202 `Operation` | Cancel or clean staged upload; FR-027, FR-066 |
| `PATCH /owner/documents/{documentId}/metadata` | Owner + CSRF | `MetadataUpdate` → 202 `Operation` | Update document display metadata; FR-024, FR-028–029 |
| `POST /owner/documents/{documentId}/classification` | Owner + CSRF | `ClassificationChange` → 202 `Operation` | Change document classification; FR-029, FR-032, FR-039–042 |
| `DELETE /owner/documents/{documentId}` | Owner + CSRF | — → 202 `Operation` | Withdraw and delete document; FR-024, FR-031, FR-056 |
| `GET /owner/documents/{documentId}/versions/{versionId}/manifest` | Owner session | — → 200 `DownloadManifest` | Authorize exact current original download; FR-006, FR-015–016, FR-030–033 |
| `GET /owner/documents/{documentId}/versions/{versionId}/chunks/{chunkIndex}` | Owner session | — → 200 `binary chunk` | Serve one verified original chunk; FR-006, FR-030, FR-033 |

### 13.5 Knowledge

| Method and path | Access | Request → primary response | Purpose / PRD |
|---|---|---|---|
| `GET /owner/knowledge` | Owner session | — → 200 `KnowledgePage` | List current owner knowledge resources; FR-020–022, FR-053 |
| `GET /owner/knowledge/{knowledgeId}` | Owner session | — → 200 `Knowledge` | Read current knowledge metadata; FR-021–022, FR-024 |
| `POST /owner/knowledge` | Owner + CSRF | `KnowledgeCreate` → 202 `Operation` | Ingest manual or curated knowledge; FR-020–025, FR-039 |
| `POST /owner/knowledge/{knowledgeId}/versions` | Owner + CSRF | `KnowledgeVersionRequest` → 202 `Operation` | Create new immutable knowledge version; FR-020–024, FR-041 |
| `POST /owner/knowledge/{knowledgeId}/classification` | Owner + CSRF | `ClassificationChange` → 202 `Operation` | Change knowledge classification; FR-022, FR-024, FR-039–042 |
| `DELETE /owner/knowledge/{knowledgeId}` | Owner + CSRF | — → 202 `Operation` | Withdraw and delete knowledge; FR-024, FR-031, FR-041, FR-056 |
| `GET /owner/knowledge/{knowledgeId}/versions/{versionId}/chunks` | Owner session | — → 200 `ChunkPage` | List permitted current knowledge chunks; FR-014, FR-021–025 |
| `GET /owner/knowledge/{knowledgeId}/versions/{versionId}/chunks/{chunkId}` | Owner session | — → 200 `KnowledgeChunk` | Read authorized one knowledge chunk; FR-014, FR-022–025 |
| `GET /owner/knowledge/{knowledgeId}/versions/{versionId}/chunks/{chunkId}/embeddings/{modelSpecId}` | Owner session | — → 200 `binary chunk` | Read authorized model-specific vector; FR-021–025 |
| `POST /owner/context/validate` | Owner + CSRF | `ContextCheck` → 200 `ContextResult` | Validate evidence before displaying local response; FR-014, FR-019, FR-022–025, FR-049 |
| `GET /owner/models` | Owner session | — → 200 `ModelCatalog` | Get reviewed browser-local asset catalog; FR-019, FR-025, FR-035, FR-043 |

### 13.6 Processing

| Method and path | Access | Request → primary response | Purpose / PRD |
|---|---|---|---|
| `POST /owner/processing/jobs` | Owner + CSRF | `JobCreate` → 201 `ProcessingJob` | Start owner local processing job; FR-021, FR-025, FR-034–038 |
| `GET /owner/processing/jobs` | Owner session | — → 200 `JobPage` | List owner processing status; FR-038, FR-053 |
| `GET /owner/processing/jobs/{jobId}` | Owner session | — → 200 `ProcessingJob` | Read one owner job status; FR-038, FR-066 |
| `POST /owner/processing/jobs/{jobId}/stage` | Owner + CSRF | `ProcessingPlan` → 201 `ProcessingStage` | Reserve local processing outputs; FR-021, FR-024–025, FR-027, FR-034–038 |
| `GET /owner/processing/jobs/{jobId}/stage` | Owner session | — → 200 `ProcessingStage` | Resume staged processing output; FR-038, FR-066 |
| `PUT /owner/processing/jobs/{jobId}/text-chunks/{chunkIndex}` | Owner + CSRF | `binary chunk` → 200 `ChunkReceipt` | Store one local extraction text part; FR-021, FR-025, FR-034–038 |
| `PUT /owner/processing/jobs/{jobId}/knowledge-chunks/{ordinal}` | Owner + CSRF | `ProcessingKnowledgeChunk` → 200 `Ack` | Stage local knowledge chunk and optional vector; FR-021–025, FR-034–038 |
| `GET /owner/processing/jobs/{jobId}/knowledge-chunks/{ordinal}` | Owner session | — → 200 `KnowledgeChunk` | Read owner-only staged chunk for review; FR-035, FR-038, FR-040 |
| `POST /owner/processing/jobs/{jobId}/finalize` | Owner + CSRF | `ProcessingFinalize` → 202 `Operation` | Verify staged processing outputs; FR-021, FR-024–025, FR-034–038 |
| `POST /owner/processing/jobs/{jobId}/review` | Owner + CSRF | — → 202 `Operation` | Confirm reviewed extraction quality; FR-035, FR-038, FR-039 |
| `POST /owner/processing/jobs/{jobId}/failure` | Owner + CSRF | `JobFailure` → 200 `ProcessingJob` | Record local processing block or failure; FR-035–038, FR-066 |
| `POST /owner/processing/jobs/{jobId}/retry` | Owner + CSRF | — → 200 `ProcessingJob` | Retry eligible interrupted local job; FR-037–038, FR-066 |
| `DELETE /owner/processing/jobs/{jobId}` | Owner + CSRF | — → 202 `Operation` | Cancel pending local processing; FR-038, FR-066 |

### 13.7 Publication

| Method and path | Access | Request → primary response | Purpose / PRD |
|---|---|---|---|
| `GET /owner/knowledge/{knowledgeId}/approvals` | Owner session | — → 200 `ApprovalPage` | List owner approval history; FR-039–042, FR-053 |
| `POST /owner/knowledge/{knowledgeId}/approvals` | Owner + CSRF | `ApprovalCandidate` → 201 `Approval` | Create exact safe-excerpt review candidate; FR-039–042 |
| `GET /owner/approvals/{approvalId}` | Owner session | — → 200 `Approval` | Read exact approval candidate/version; FR-040–042 |
| `POST /owner/approvals/{approvalId}/publish` | Owner + CSRF | `PublishRequest` → 202 `Operation` | Explicitly approve and publish reviewed excerpt; FR-009, FR-024, FR-039–042 |
| `POST /owner/approvals/{approvalId}/withdraw` | Owner + CSRF | — → 202 `Operation` | Withdraw an approved public revision; FR-024, FR-041–042, FR-056 |
| `GET /owner/public-topics` | Owner session | — → 200 `OwnerTopicPage` | List reviewed public topics and status; FR-009, FR-040, FR-053 |
| `POST /owner/public-topics` | Owner + CSRF | `TopicCandidate` → 202 `Operation` | Explicitly approve safe public topic revision; FR-009, FR-010, FR-040–042 |
| `GET /owner/public-topics/{topicId}` | Owner session | — → 200 `OwnerTopic` | Read current public topic revision; FR-040–042 |
| `POST /owner/public-topics/{topicId}/versions` | Owner + CSRF | `TopicCandidate` → 202 `Operation` | Review new public topic version; FR-024, FR-040–042 |
| `DELETE /owner/public-topics/{topicId}` | Owner + CSRF | — → 202 `Operation` | Deactivate public topic; FR-024, FR-041–042 |

### 13.8 Sharing

| Method and path | Access | Request → primary response | Purpose / PRD |
|---|---|---|---|
| `POST /owner/grants` | Owner + CSRF | `GrantCreate` → 201 `GrantCreated` | Create exact Restricted access link; FR-004, FR-017, FR-032 |
| `GET /owner/grants` | Owner session | — → 200 `GrantPage` | Review owner grants; FR-004–005, FR-053 |
| `GET /owner/grants/{grantId}` | Owner session | — → 200 `Grant` | Inspect grant scope and status; FR-004–005 |
| `DELETE /owner/grants/{grantId}` | Owner + CSRF | — → 202 `Operation` | Revoke grant and all redemption sessions; FR-005, FR-056 |

### 13.9 Restricted

| Method and path | Access | Request → primary response | Purpose / PRD |
|---|---|---|---|
| `POST /restricted/auth/redeem` | Anonymous | `GrantRedeem` → 200 `RestrictedSession` | Redeem fragment secret to scoped cookie; FR-004–005, FR-017 |
| `GET /restricted/auth/session` | Restricted session | — → 200 `RestrictedSession` | Read current grant session; FR-004–005, FR-017 |
| `POST /restricted/auth/logout` | Restricted + CSRF | — → 204 `none` | End only this redemption session; FR-004–005, FR-051 |
| `GET /restricted/resources` | Restricted session | — → 200 `RestrictedResourcePage` | List currently permitted grant scope; FR-004, FR-017, FR-022 |
| `GET /restricted/resources/{resourceId}/versions/{versionId}/content` | Restricted session | — → 200 `ChunkPage` | List scope-authorized eligible view chunks; FR-017, FR-022–025 |
| `GET /restricted/resources/{resourceId}/versions/{versionId}/content/chunks/{chunkId}` | Restricted session | — → 200 `KnowledgeChunk` | Read one scoped chunk locally; FR-017, FR-022–025, FR-051 |
| `POST /restricted/context/validate` | Restricted + CSRF | `ContextCheck` → 200 `ContextResult` | Revalidate local scoped evidence; FR-005, FR-017, FR-022–025, FR-051 |
| `GET /restricted/models` | Restricted session | — → 200 `ModelCatalog` | Retrieve permitted browser-local public asset catalog; FR-017, FR-019, FR-025 |
| `GET /restricted/documents/{documentId}/versions/{versionId}/manifest` | Restricted session | — → 200 `DownloadManifest` | Authorize granted original manifest; FR-004–006, FR-017, FR-030–033 |
| `GET /restricted/documents/{documentId}/versions/{versionId}/chunks/{chunkIndex}` | Restricted session | — → 200 `binary chunk` | Serve one authorized granted chunk; FR-004–006, FR-030–033 |

### 13.10 Memory

| Method and path | Access | Request → primary response | Purpose / PRD |
|---|---|---|---|
| `GET /owner/conversations` | Owner session | — → 200 `ThreadPage` | List owner conversations; FR-048–049, FR-053 |
| `POST /owner/conversations` | Owner + CSRF | `ThreadCreate` → 201 `Thread` | Start private persistent owner thread; FR-048–049 |
| `GET /owner/conversations/{threadId}` | Owner session | — → 200 `Thread` | Reopen private thread; FR-048–049 |
| `GET /owner/conversations/{threadId}/messages` | Owner session | — → 200 `MessagePage` | Read bounded private history; FR-048–052 |
| `POST /owner/conversations/{threadId}/messages` | Owner + CSRF | `MessageCreate` → 201 `Message` | Save owner or local assistant message; FR-048–052 |
| `GET /owner/conversations/{threadId}/memory` | Owner session | — → 200 `MemoryPage` | Retrieve authorized current thread memory; FR-049–052 |
| `POST /owner/conversations/{threadId}/memory` | Owner + CSRF | `MemoryCreate` → 201 `MemoryItem` | Save local derived owner context; FR-048–052 |
| `DELETE /owner/conversations/{threadId}` | Owner + CSRF | — → 202 `Operation` | Delete owner thread and derivatives; FR-050, FR-056 |
| `POST /owner/conversations/clear` | Owner + CSRF | — → 202 `Operation` | Clear all owner conversation history; FR-050, FR-056 |

### 13.11 Generation

| Method and path | Access | Request → primary response | Purpose / PRD |
|---|---|---|---|
| `GET /owner/generation/drafts` | Owner session | — → 200 `DraftPage` | List private saved local drafts; FR-043–047 |
| `POST /owner/generation/drafts` | Owner + CSRF | `DraftCreate` → 201 `Draft` | Save browser-generated ordinary draft; FR-043–047 |
| `GET /owner/generation/drafts/{draftId}` | Owner session | — → 200 `Draft` | Review private saved draft; FR-043–047 |
| `POST /owner/generation/drafts/{draftId}/review` | Owner + CSRF | `DraftReview` → 200 `Draft` | Confirm immutable draft content; FR-044–047 |
| `POST /owner/generation/drafts/{draftId}/artifacts/uploads` | Owner + CSRF | `ArtifactUploadRequest` → 201 `UploadSession` | Reserve optional encrypted saved export; FR-045–047 |
| `DELETE /owner/generation/drafts/{draftId}` | Owner + CSRF | — → 202 `Operation` | Delete private draft and dependent saved outputs; FR-046, FR-056 |
| `GET /owner/artifacts` | Owner session | — → 200 `ArtifactPage` | List saved generated files; FR-045–047, FR-053 |
| `GET /owner/artifacts/{artifactId}` | Owner session | — → 200 `Artifact` | Read generated file metadata; FR-045–047 |
| `GET /owner/artifacts/{artifactId}/manifest` | Owner session | — → 200 `DownloadManifest` | Authorize generated file download; FR-045–047 |
| `GET /owner/artifacts/{artifactId}/chunks/{chunkIndex}` | Owner session | — → 200 `binary chunk` | Serve bounded saved generated bytes; FR-045–047 |
| `DELETE /owner/artifacts/{artifactId}` | Owner + CSRF | — → 202 `Operation` | Delete saved generated file; FR-046, FR-056 |

### 13.12 Administration

| Method and path | Access | Request → primary response | Purpose / PRD |
|---|---|---|---|
| `GET /owner/operations/{operationId}` | Owner session | — → 200 `Operation` | Read durable mutation operation status; FR-038, FR-053, FR-056, FR-066 |
| `POST /owner/operations/{operationId}/advance` | Owner + CSRF | — → 202 `Operation` | Advance bounded authorized operation; FR-038, FR-053, FR-056, FR-057–061, FR-066 |
| `GET /owner/audit` | Owner session | — → 200 `AuditPage` | View redacted access and operation logs; FR-053–055 |
| `GET /owner/resources/usage` | Owner session | — → 200 `UsageReport` | Read zero-cost capacity and usage status; FR-062–066 |
| `POST /owner/resources/public-pause` | Owner + CSRF | `PublicPause` → 202 `Operation` | Pause or request safe resume of public AI; FR-062–065 |

### 13.13 Backup & Restore

| Method and path | Access | Request → primary response | Purpose / PRD |
|---|---|---|---|
| `GET /owner/backups` | Owner session | — → 200 `BackupJobPage` | List safe backup/restore progress history; FR-057–061 |
| `GET /owner/backups/{jobId}` | Owner session | — → 200 `BackupJob` | Read owner backup or restore job status; FR-057–061 |
| `POST /owner/backups/exports` | Owner + CSRF | `BackupExportRequest` → 202 `BackupJob` | Start consistent owner encrypted-local export; FR-057, FR-061 |
| `GET /owner/backups/exports/{jobId}/inventory` | Owner session | — → 200 `BackupInventory` | Read validated export snapshot inventory; FR-057, FR-061 |
| `GET /owner/backups/exports/{jobId}/records` | Owner session | — → 200 `BackupRecordPage` | Page logical snapshot record descriptors; FR-057, FR-061 |
| `GET /owner/backups/exports/{jobId}/records/{recordId}/parts/{partNo}` | Owner session | — → 200 `binary chunk` | Read one bounded authorized snapshot part; FR-057, FR-061 |
| `POST /owner/backups/exports/{jobId}/complete` | Owner + CSRF | `ExportComplete` → 202 `Operation` | Finish encrypted-local export workflow; FR-057, FR-061 |
| `POST /owner/backups/restores` | Owner + CSRF | `RestoreStart` → 202 `BackupJob` | Start verified staged restore; FR-058–060 |
| `POST /owner/backups/restores/{jobId}/records` | Owner + CSRF | `BackupRecordDescriptor` → 201 `RestoreRecordSession` | Register one typed staged logical record; FR-058–059 |
| `GET /owner/backups/restores/{jobId}/records/{recordId}` | Owner session | — → 200 `RestoreRecordSession` | Resume one staged restore record; FR-058–059, FR-066 |
| `PUT /owner/backups/restores/{jobId}/records/{recordId}/parts/{partNo}` | Owner + CSRF | `binary chunk` → 200 `ChunkReceipt` | Upload bounded typed restore record part; FR-058–059 |
| `POST /owner/backups/restores/{jobId}/records/{recordId}/finalize` | Owner + CSRF | `RestoreRecordFinalize` → 200 `RestoreRecordSession` | Validate one staged record; FR-058–059 |
| `POST /owner/backups/restores/{jobId}/validate` | Owner + CSRF | `RestoreValidate` → 202 `Operation` | Validate full staged inventory and relationships; FR-058–060 |
| `GET /owner/backups/restores/{jobId}/review` | Owner session | — → 200 `RestoreReview` | Review staged recovery and historical deletions; FR-058–061 |
| `POST /owner/backups/restores/{jobId}/activate` | Owner + CSRF | `RestoreActivate` → 202 `Operation` | Explicitly activate validated staged vault; FR-058–061 |
| `POST /owner/backups/{jobId}/cancel` | Owner + CSRF | — → 202 `Operation` | Cancel eligible backup or restore job; FR-059–061, FR-066 |

## 14. Contract traceability and exclusions

| Approved PRD capability | Contract coverage | Proof needed |
|---|---|---|
| FR-001–007 Authentication / authorization | Owner auth, scoped grants, context and chunk checks, protected identity download | FG-05/10 |
| FR-008–013 Public chat | Public status/topics/answers; owner public-only budget; no public transcript endpoint | FG-03/07 |
| FR-014–019 Owner/Restricted chat | Authorized metadata, scoped chunks, current context check, local intent and local generation, owner document downloads | FG-04/05/09/10 |
| FR-020–025 RAG | Knowledge versions, processing and local embeddings, approvals and public revisions, dependency fences | FG-02/03/04/10 |
| FR-026–033 Vault | Resumable uploads, replacement, exact binary manifests, metadata, class, delete, integrity | FG-02/06/10 |
| FR-034–038 OCR | Browser-local parsing/OCR job stages, review, blocked/retry/failure independent original | FG-04/09 |
| FR-039–042 Approval | Private default, safe candidate, explicit publish and withdrawal/topic revision | FG-03/10 |
| FR-043–047 Generation | Local draft, review, local TXT/PDF/DOCX, optional retained artifact; no identity creation or automatic send | FG-04/06/09 |
| FR-048–052 Owner memory | Threads, sequence messages, memory, delete/clear; no visitor memory or external confidential AI | FG-02/04/10 |
| FR-053–056 Owner dashboard | Management routes, safe audit, query filters, operation status and confirmation | FG-02/05/10 |
| FR-057–061 Backup and recovery | Encrypted local backup, typed staged recovery, review and new generation | FG-06/08/10 |
| FR-062–066 Resource management | Usage, public pause, workload states, bounded free-only operations, no paid provisioning | FG-01/02/06/07 |

Detailed per-operation FR mapping in YAML x-prd-requirements and registry; local browser-only requirements deliberately do not introduce inference endpoints. Existing PRD exclusions remain: no public uploads, ordinary user accounts, third-party data ingestion, autonomous sending, public document generation or public persistent conversations, paid infrastructure or mandatory continuously running laptop.

## 15. Verification plan and release acceptance

Tests below are future authorized-development acceptance criteria, using synthetic names, dummy PDF/image files and unique fictional confidentiality markers, never real Aadhaar/PAN. Build contract tests from YAML and semantic tests from this document. Test correct CORS/host separation and bypass direct HTTP requests as well as UI.

| ID | Test | Pass criterion |
|---|---|---|
| API-T01 | Valid/invalid owner password, UID mismatch, signup/recovery, idle/absolute expiry/logout/epoch | Generic failure; no protected route reachable with wrong/expired cookie; password-only owner access |
| API-T02 | Wrong origin, CSRF missing/forged, wrong host cookie, cross-site request | No mutation or protected delivery; public worker cannot access control/vault |
| API-T03 | Anonymous and Restricted route matrix, guessed IDs, alternate version, revoked grant, action mismatch | Uniform unavailable, no enumeration or identity leakage |
| API-T04 | Grant creation/redeem/duplicate/conflicting retry/expiry/revoke during chunk download | Creation secret disclosed once, no replay from idempotency journal; valid scoped redemption only; next unauthorized chunk denied; copies already delivered not recoverable |
| API-T05 | Concurrent upload at exact 100 originals/250 MB; 10 MB boundary, replacement at full cap | Atomic admission and exact logical/physical holds; no over-allocation; target verified before release |
| API-T06 | Wrong index/hash/size, duplicate same/conflict, missing chunk, resume and cancel | Exact bytes reconstruct; no incomplete publish; reservation reclaimed after verified cleanup |
| API-T07 | Corrupt ciphertext, manifest, generation AAD, key wrap, version | No content served; safe error, no substitute |
| API-T08 | Source replacement/delete/classification mid OCR/context/download and pending ops | Old version becomes inaccessible, no stale derived delivery, fail closed on ambiguous journal |
| API-T09 | Public prompt injection, sensitive marker, unknown topic, mixed Telugu-English, stale catalog | Raw question local only; provider call contains exactly safe approved context; abstain if unsupported |
| API-T10 | Publication/withdrawal concurrent with inference and cross-DB crash | Epoch and revision recheck; no obsolete answer/fact; safe gate and journal recovery |
| API-T11 | Private browser OCR/scans, models unsupported, network instrumentation | No confidential remote AI calls; blocked local feature; safe original lookup independent |
| API-T12 | Role/bounds/sequence/derived source checks; memory deletion/clear | Only owner retains data; after deletion related memory unavailable; no visitor conversation storage |
| API-T13 | Local resume/report/letter and export TXT/PDF/DOCX, missing facts, identity intent | Reviewed fact-grounded outputs, placeholders, correct formats/languages; no fake ID or auto send |
| API-T14 | Public quota saturation, hold uncertainty, owner priority, provider global limit | Public pause first, no paid fallback; honest owner unavailability if shared cap exceeded |
| API-T15 | Idempotency duplicate/altered request and ETag missing/stale, lost response/advance retry | No duplicate durable effect, correct 409/412/428, no false DONE |
| API-T16 | Backup wrong secret, tampered part/inventory, forged JSON, inconsistent graph, quota | Reject locally/server independently; active pointer unchanged; no credentials exported |
| API-T17 | Full-size encrypted recovery in inactive slot, deleted items, review stale, crash before/after switch | Explicit review; single verified active generation, old grant/session denied; public off |
| API-T18 | Request/response/log/analytics/CDN/service worker payload inspection | No sensitive markers in public storage/AI/logs; no protected caching or secret logging |
| API-T19 | Worker Free CPU, D1 row ops/storage, auth usage, cross-store failures, measured 10 MB crypto and full backup | Actual account free caps and compatibility proven; deny/disable unmet features, no billing |
| API-T20 | Pagination/path/headers/UTF-8/JSON schema fuzzing, malformed/oversized zip/PDF | Safe bounded rejection; no injections, unbounded memory or unsupported parser execution |
| API-T21 | Restore activation response lost/session revoked, next login and reconciliation | Safe state discoverable; no old session/rollback bypass |
| API-T22 | Overnight laptop off, unrelated device access, provider quota/availability interruption | Independent hosting shown when available, understandable downtime; no unverified 24/7 guarantee |

Security gate requires route-by-route authorization, synthetic leak tests, dependency review, CSP/no telemetry, credential and key handling, provider retention risks, actual quota measurements, backup restoration and explicit owner authorization before real confidential documents. Contract checks do not replace these tests.

**Static document validation performed:** locally parsed the YAML, checked all 123 named schemas with JSON Schema Draft 2020-12, resolved 1,787 internal references, checked 112 unique operations across 92 paths (path/parameter agreement, security scheme references, response content, registry coverage), and validated five illustrative JSON request/response examples against their schemas. No complete independent OpenAPI conformance validator was available; no live network, deployment, API contract test, provider or privacy runtime test was performed. This is design-level syntax/structure evidence only.

## 16. Feasibility gates (unchanged)

| Gate | API contribution | Status at design review |
|---|---|---|
| FG-01 | Independent free hosted surfaces and API origins | Pending runtime, no SLA |
| FG-02 | Bounded encrypted D1 chunks, generation/fences, exact schema | Candidate, real D1 CPU/storage compatibility pending |
| FG-03 | Approved public topic-only AI, abstention, budgets | Pending model/quotas/quality |
| FG-04 | Browser-local private/restricted OCR/embedding/RAG/generation interfaces | Pending supported-device isolation and performance; external confidential AI blocked |
| FG-05 | Fixed UID, password-only, secure session/grant lifecycle | Pending auth/provider signup/recovery/security |
| FG-06 | Exact original quota/bytes, chunk hashes, bounded staging | Pending measured target and integrity |
| FG-07 | Quota reservations, public pause/owner priority | Pending account billing and quota evidence; no paid fallback |
| FG-08 | Typed local-encrypted backup and A/B restore | Pending package framing/KDF and full-size runtime validation |
| FG-09 | Bilingual local handling, scanned OCR and document exports | Pending actual quality/device/file-library tests |
| FG-10 | Real confidential upload and owner use | **Blocked** until all relevant release gates pass, security review and explicit owner permission |

Residual risks inherited: compromised browser/device/cloud account or supply chain, operator-visible runtime plaintext, forwarded grant copied before redemption, provider data retention/time travel, irrecoverable local backup secret, delayed cleanup and no guaranteed free-tier uptime, model errors/false grounding, free Worker CPU constraints e.g. 10ms budget must be verified in target account and actual workload. Cross-instance atomicity unavailable; ambiguous state intentionally reduces availability. Local processing can block on low-memory or unsupported device; this is not permission to substitute remote AI. New API-specific risk: numerous endpoints require consistent policy checks; per-route middleware alone insufficient without resource/version authorization. Typed record staged restore may require approved schema amendment after validation.

## 17. Review and configuration register

No provider account creation, deployment, D1 instance creation, auth configuration, model call, real identity upload, production integration, billable service, source application development or test execution against a live API was performed. The contract uses reserved example.invalid origins, fictional IDs and design-only limits. Actual routes, deployment hostnames and support matrix need review at authorized development phase. The companion can be used by Codex to generate contract tests only after separate permission to begin development; do not run interfaces or provision services just because the design is approved.

| Document / stage | State |
|---|---|
| Requirements baseline | Approved |
| PRD v1.0 | Approved |
| System Design Architecture v1.0 | Approved |
| Database Design v1.0 | Approved |
| API Design v1.0 and OpenAPI companion | Prepared; pending explicit approval |
| Development and infrastructure provisioning | Not authorized |
| Real confidential data | Blocked |

Owner approval requested for API origins and role separation, wire schemas and complete route catalog, session/CSRF/idempotency/revision conventions, chunk transfer, local private processing handoffs, public topic-only requests, async progress/cancellation, typed local-encrypted backup/restore, proposed protocol bounds, residual risks and pending gates. Approval of API design does not waive any gate or authorize paid services. Next planning decision: approve API v1.0, then separately review development plan/feasibility test authorization or request corrections.

## 18. Standards and implementation references

- Approved MySelf AI PRD v1.0, System Design Architecture v1.0 and Database Design v1.0 (project's authoritative baselines).
- OpenAPI Initiative, [OpenAPI Specification 3.1.1](https://spec.openapis.org/oas/v3.1.1.html): operation contracts, security schemes, schemas and responses.
- IETF, [RFC 9457: Problem Details for HTTP APIs](https://www.rfc-editor.org/rfc/rfc9457.html): structured error contract.
- Cloudflare, [Workers limits](https://developers.cloudflare.com/workers/platform/limits/): provider CPU/request constraints must be confirmed in target free account.
- Cloudflare, [D1 Worker API database methods](https://developers.cloudflare.com/d1/worker-api/d1-database/): local batch/operation semantics; no cross-database atomicity claim.
- Cloudflare, [D1 SQL statements](https://developers.cloudflare.com/d1/sql-api/sql-statements/): future runtime compatibility checks.

Provider limits can change. Prior approved architecture feasibility evidence is not a live API proof. Refer to source documents for full original provider assumptions and retention definitions.

