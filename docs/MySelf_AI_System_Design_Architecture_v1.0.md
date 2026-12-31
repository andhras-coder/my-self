# MySelf AI — System Design Architecture Document

**Version:** 1.0  
**Date:** 31 December 2026  
**Product owner:** Muni Reddy  
**Input:** MySelf AI PRD v1.0 (explicitly approved by the owner)  
**Status:** Architecture proposal for owner approval; documentary feasibility review completed; runtime and release gates pending  
**Authorization:** Architecture documentation only. No code implementation, cloud resource creation, account setup, deployment, spending, provider trials or real confidential document uploads have been performed or authorized.

---

## 1. Executive summary and decision

MySelf AI needs a personal RAG assistant, secure original-document vault, controlled public/restricted sharing, owner memory, OCR and document generation. It must respect a strict ₹0 additional-expenditure constraint and cannot depend on an always-running personal computer.

**Recommended architecture:** a small serverless web system using Cloudflare Workers Free and D1 Free, Firebase Authentication on its no-cost Spark plan for the single owner, and a separate, privacy-isolated in-browser processing path for confidential OCR, embeddings, inference and document generation. Cloudflare Workers AI Free is a candidate for generation over **only explicitly approved public facts**. No other external AI path receives private or restricted content.

This is a conditional design, not a declaration that the entire MVP is feasible or deployable today. Official provider documentation establishes a plausible free-resource envelope and a browser-compute option. It does not establish performance, actual account eligibility, safe retention behavior, device compatibility, successful encryption/download, or continuous availability. The Cloudflare Free CPU limit is especially important. The entire system must be tested with synthetic data after separate authorization.

**Decisions required upon review:**

1. Approve the proposed technology choices and separation of public/cloud and private/browser AI.
2. Accept that confidential AI/OCR requires a currently active, compatible owner or restricted visitor device; a continuously running laptop is not needed. No sensitive operation can be moved to a third-party AI service if its local path fails.
3. Retain 24/7 access as a target, not a free-tier uptime guarantee. No paid plan or automatic upgrade is permitted.
4. If a validated capacity, device, availability or security gate fails, decide whether to revise the affected requirement or authorize a limited scope. This document does **not** silently reduce the approved 66 functional requirements.

### 1.1 Document control

| Revision | Date | Change | Status |
|---|---|---|---|
| 1.0 | 31 Dec 2026 | Verified official documentation; proposed free-tier architecture and privacy boundary; defined blockers, sizing and validation plan | Review pending |

The approved PRD remains authoritative. This document resolves architectural choices at proposal level. Database tables, columns, migrations, physical index definitions, endpoint routes, request/response schemas and OpenAPI contracts will be specified in the next two documents. No software implementation belongs to this deliverable.

## 2. Architecture drivers

| Driver | Design consequence |
|---|---|
| Strict zero additional expenditure | Only genuinely free plans with documented rejection/limits; no usage-billed service subscriptions or credit-dependent trial. Verify actual account configuration later. |
| Independent availability | Hosted static frontend and event-driven API; confidential compute occurs on the device actively using the app, not a home server. |
| Single owner, password only | Managed password verification, fixed owner identity, backend-controlled sessions and revocation. No visitor registration or additional factor for sensitive downloads. |
| Public, Restricted, Private | Separate public data projection and isolated public AI Worker; scoped restricted link redemption; owner-only Private resource access. |
| Original document preservation | Encrypted binary chunks with digest/manifest; exact bytes returned; no AI required. |
| Never send confidential content to external AI | Browser-local processing and constrained server storage; cloud AI gets approved public excerpts plus fixed canonical intent only. |
| 100 originals / 10 MB each / 250 MB total | Plan for aggregate and per-file reservations, chunks, metadata, staging, and backup restoration; enforce both logical and physical ceilings. |
| Telugu and English | Unicode-safe text paths; Telugu OCR and bilingual retrieval/generation benchmark; mixed-language query handling. |
| Owner memory, PDF/DOCX/TXT generation | Private encrypted persistent records, local model and local export libraries; file formats and rendering measured. |
| Graceful exhaustion | Public pause, owner reserve where feasible, safe rejection ahead of quota, no billing fallback. |
| Security first | Fail closed, synthetic fixtures, evidence-based release, confidentiality and cost constraints prevail over availability. |

## 3. Official documentation feasibility review

### 3.1 Evidence levels

- **Documented:** official source describes a plan/feature/limit as of this review.
- **Candidate:** design appears compatible with documented conditions; actual account, usage, performance and control verification still required.
- **Pending:** documentary evidence is insufficient for the relevant gate, or requires a live synthetic test.
- **Blocked:** the proposed technique conflicts with a hard constraint or lacks a verified compliant path under specified conditions.
- **Pass:** reserved for observed evidence satisfying the complete PRD gate. No gate is marked Pass merely from reading a pricing page.

### 3.2 Infrastructure comparison

| Component | Candidate / alternative | Documented evidence | Architecture disposition |
|---|---|---|---|
| Frontend and API | Cloudflare Workers Free with static assets | 100,000 Worker requests/day, 10 ms CPU/request, 128 MB memory; static asset requests that do not invoke the Worker are free and unlimited; static asset limit 25 MiB each [S01–S03]. | **Selected candidate.** Very short Worker operations, no server-side OCR or large model. Runtime tests required. |
| Relational metadata and encrypted binary vault | Cloudflare D1 Free | 10 databases, 500 MB per database, 5 GB account storage, 5M rows read/day and 100k rows written/day. String/BLOB/row limit 2,000,000 bytes. Free queries fail at relevant quotas [S04–S05]. | **Selected candidate.** Store bounded encrypted chunks, separate databases and active/standby restore. Not a general object store; validate BLOB performance and physical size. |
| Object storage | Cloudflare R2 | Included free monthly usage but R2 requires a subscription/checkout and bills above included usage [S06]. | **Not selected.** Included allowance is not a no-spend guarantee. |
| PostgreSQL and storage | Supabase Free | 500 MB database, 1 GB file storage, 5 GB egress; free projects may pause after a week of low activity [S07]. | **Not selected as primary.** Attractive DB/storage, but inactivity pause conflicts with availability goal. Do not keep it awake through artificial traffic. |
| Owner authentication | Firebase Authentication, Spark/no-payment plan; email/password | Spark offers no-cost use without payment information for supported services; auth limits and password authentication/REST/JWT validation are documented [S08–S12]. | **Selected candidate.** Fixed owner UID; app session independently checked. Verify no-payment activation, email/password and signup restriction/recovery on actual plan. |
| Public generation | Workers AI Free, candidate Gemma 4 26B A4B IT | Daily free allocation 10,000 neurons; operations fail when exceeded on Free; some models require Paid. Gemma model is listed, official release notes identify multilingual support and free availability, and published unit rates exist [S13–S17]. | **Selected candidate, public-only.** Confirm model availability on Free and license/terms before use; no paid-only models. |
| Public and private embeddings | Transformers.js browser runtime | Browser inference uses ONNX Runtime with WASM CPU or WebGPU; embeddings supported [S18]. | **Selected candidate.** Pin a multilingual model, evaluate Telugu and English; same model/ranking convention for each corresponding index. |
| Private inference | WebLLM with small quantized local model; optional evaluated Transformers.js generation | WebLLM executes on a WebGPU-capable browser [S19]; Transformers.js can execute models locally [S18]. | **Conditional.** No confidential cloud inference. Device/model/accuracy/performance are unproven; blocked on devices that fail. |
| Private OCR | Tesseract.js in an isolated browser processing workspace; PDF.js for rasterization | Tesseract.js supports browser OCR, requires PDF page rasterization instead of direct PDF OCR; PDF.js parses/renders PDFs; Tesseract has Telugu model assets [S20–S22]. | **Conditional.** Pin language data, test accuracy and privacy. No external OCR API. |
| Document extraction and generation | PDF.js, Mammoth, SheetJS CE, docx browser packer; browser PDF generator | Client-side parsing/extraction and DOCX Blob output supported by documented libraries [S21, S23–S25]. | **Conditional.** Select/verify PDF renderer and Telugu fonts/shaping. Export files locally. |
| Vector database | Dedicated managed vector service | Not required for one owner and bounded corpus. | **Not selected.** Small versioned vector sets stored in D1, ranked in browser or through constrained public topic lookup. Avoid extra billing and private vector export. |

No free cloud AI service was established as a compliant general solution for sending confidential files or private user conversations to a remote LLM. Even a provider's stated non-training/limited-retention policy does not waive the explicit prohibition on sending this material to an external AI service.

### 3.3 Privacy feasibility

| Data or processing | Proposed place | Result of documentary review |
|---|---|---|
| Approved public fact/excerpt and fixed canonical public question | Public D1 projection and Workers AI Free | Candidate. Workers AI says it does not train on customer content; standard stateless inference has limited retention with exceptions, and stateful features/gateway logging can retain content [S26]. Only approved public data allowed. |
| Raw visitor chat / arbitrary visitor question | Session memory in browser; no permanent transcript | Candidate. Do not send raw free-form visitor prompt or conversation to external AI; obtain a safe canonical intent instead. |
| Original Private / Restricted document | Authorised Cloudflare storage/API; encrypted database rows | Candidate. D1 provider-side encryption at rest and TLS are documented [S27]; add application encryption, scoped authorization and reviewed cloud trust before real files. |
| Confidential OCR, embeddings, private prompts, private generated content | Active device browser in isolated processing origin/worker | Candidate technique; **runtime feasibility pending**. Never external AI. If device or safe isolation is unsupported, block affected task. |
| Owner conversation memory | Private D1 encrypted content, decrypted only for authorized owner or permitted browser processing | Candidate; test storage encryption, retention, deletion and redacted logs. |
| Restricted visitor experience | Scope-limited frontend/API, device-local inference if needed | Candidate; restricted content never joins Public projection or cloud AI. Context remains temporary. |
| Backups | Encrypted owner-controlled file; manual browser export/restore | Candidate; test streaming, integrity, restore and limits. D1 Time Travel has 7-day Free history [S28], which is not equivalent to the owner's backup. |
| Data residency / operational retention | Provider location and terms review | Pending. D1 locality controls and Worker execution location are distinct [S29]; no India-only processing claim is made. Confirm applicable data handling, provider/platform retention and operator access before production. |

**Important:** the cloud storage/API may process bytes transiently as authorized application infrastructure, but it is not an AI provider path. It remains a trusted-host candidate, subject to FG-10. App encryption using server-held keys is not end-to-end encryption against the hosting account/operator. All real identity documents remain prohibited until the owner reviews the security evidence.

## 4. Architectural decisions (ADRs)

| ADR | Decision | Rationale / trade-off | Status |
|---|---|---|---|
| ADR-01 | React + TypeScript responsive SPA, static frontend, TypeScript Worker API | Lightweight deployment, browser ML and local export ecosystem; avoids persistent Python server CPU/RAM. | Proposed |
| ADR-02 | Serverless Cloudflare Workers Free and D1 Free, not always-on service | Documented free hard limits and independent hosting; 10 ms CPU is restrictive and must be measured. | Proposed |
| ADR-03 | Firebase Spark email/password for fixed owner plus app-issued revocable session | Avoid bespoke password storage/hash work on 10 ms Worker; external authentication only, not AI. Signup/config and recovery gates remain. | Proposed |
| ADR-04 | Separate Public Worker and public-only database projection | No private bindings or private action tools exist in public code path; smaller blast radius. | Proposed |
| ADR-05 | Restricted service entrypoint with scope-only operation interface | Grant validates on every retrieval/download; restricted edge never directly queries private storage or general admin functions. | Proposed |
| ADR-06 | Browser-local confidential OCR, embedding, RAG and generation | Eliminates external confidential AI calls; requires compatible device, model downloads and performance verification. | Conditional |
| ADR-07 | Workers AI only for controlled canonical public prompts and approved facts | Provides cloud public AI without transmitting arbitrary user message or any private context. Free-text nuance is a quality risk. | Proposed |
| ADR-08 | Application-encrypted binary chunks in D1; no R2 or paid object storage | Fits target theoretically with chunked rows and explicit storage budget; row/BLOB overhead and transfer CPU require pilot. | Conditional |
| ADR-09 | Explicit publication and source versioning; fresh policy checks prior to delivery | Fail-closed visibility independent of stale vectors, model decisions or caches. | Proposed |
| ADR-10 | Owner-local generation/export and encrypted backup; dual-slot staged restore | Private outputs and recovery remain within permitted boundary; target device must handle bounded jobs. | Conditional |
| ADR-11 | No RabbitMQ, background always-on worker, LangGraph service, PostgreSQL or separate vector DB initially | Keep account/compute footprint small; use modular handlers, job state and browser processing. The owner's previous stack is not a hard requirement. | Proposed |
| ADR-12 | All free-resource flags default off until plan limits and permissions reviewed | No charge or unauthorized data fallback. Failed gates block affected capability and need owner decision. | Mandatory principle |

## 5. High-level system context

The public visitor, restricted visitor and owner have separate origins and distinct trust paths. The public webpage is the only anonymous link intended for general sharing. The restricted link leads to a grant-specific origin/view. The owner interface has authenticated access to administrative and private resources.

```mermaid
flowchart LR
  O["Owner browser"]
  V["Public visitor browser"]
  R["Restricted visitor browser"]
  P["Public web app & API"]
  A["Owner web app & API"]
  S["Restricted web app & API"]
  I["Firebase Auth (Spark)"]
  B["Internal vault & policy service"]
  D["D1 private control + encrypted data"]
  K["D1 approved-public projection"]
  L["Workers AI: public-only"]
  W["Local isolated OCR / embeddings / LLM / exports"]
  E["Owner-controlled encrypted backup"]
  V --> P
  R --> S
  O --> A
  A --> I
  A --> B
  S -->|"scoped operations only"| B
  B --> D
  B -->|"explicit approved excerpts / withdrawal"| K
  P --> K
  P -->|"canonical intent + public evidence only"| L
  O <--> W
  R <--> W
  O <--> E
  W -. "NO confidential data route" .- L
```

The dashed line denotes a prohibited path, not a network connection. Local processing workspaces are separately instantiated on each authorized device, not a shared cross-user runtime. There is no Public-to-vault service binding, no general tool execution on public chat and no hosted private AI endpoint.

### 5.1 Logical components

| Component | Responsibility | Boundary / dependencies |
|---|---|---|
| Public SPA | Anonymous Q&A, language selection, temporary context, safe topics, citation presentation | Public origin; no owner cookie, private knowledge, trace or downloads |
| Public Query Worker | Validate controlled topic IDs/locale, apply rate and quota policy, retrieve current approved facts, generate/validate answer, return evidence labels | PUBLIC_DB + public AI binding only |
| Owner SPA | Login, private chat, vault dashboard, document/knowledge review, sharing, conversation history, generation, logs and backups | Owner origin; authenticated session; local processing workspace |
| Owner API Worker | Authenticate, manage owner actions, validate requests, issue sessions, publish/withdraw facts, grant management, quota status | Firebase Auth, internal service, authorized publication operations; no external private AI binding |
| Restricted SPA/API | Redeem grants and provide limited view/chat/download, without owner credentials | Separate origin; no direct PRIVATE_DB binding; internal scoped service only |
| Internal Vault/Policy Service | Central authoritative session/grant/role/resource policy, original file operations, encrypted metadata, memory, jobs, recovery state | Internal Worker service binding, no public route; separate explicit owner/scoped interfaces [S30] |
| Browser Processing Workspace | Validate inert document content, extract, OCR, local embeddings, semantic ranking, local generation, file hashing, local file export | Dedicated isolated browser processing; no AI outbound network while handling sensitive data |
| Public Knowledge Projection | Only explicitly approved excerpts, topic labels, source labels, current version and active status; public retrieval metadata | Separate D1 database, no private originals or owner history |
| Control Store | Session/grant hash, policy state, active vault slot, reservations, minimal audit and owner resource counters | D1 access only from trusted service; no public read |
| Vault Slots A/B | Active encrypted originals and private/restricted derivatives, owner memory, generated output metadata; inactive slot for staged restore | D1 databases with per-slot quota; not concurrently accessible as authoritative |
| Resource Control | Admission limits, token estimates, daily counters, public pause and cleanup state | Transactional admission plus provider plan limits; avoid high CPU |
| Backup/Restore Coordinator | Consistent export snapshot, encrypted package, validation, isolated restore and activation | Owner only; device encryption/recovery secret; no permanent extra cloud backup |

These are logical modules and a small number of separately bound Workers, not a fleet of always-on microservices. Internal implementation can remain modular within a service. No database is directly exposed to public internet queries.

### 5.2 Deployment topology

| Resource | Proposed location / plan | Minimum quantity |
|---|---|---:|
| Static app bundles | Workers Free static assets, separate origins | 3 (public, owner, restricted) |
| Serverless Workers | Workers Free; public, owner, restricted and internal vault service | 4 logical deployments |
| D1 databases | Free; control, public projection, vault-a, vault-b | 4 |
| Account owner identity | Firebase Spark, one pre-provisioned identity; no visitor accounts | 1 |
| External public AI binding | Workers AI Free, only on public Query Worker | 1 |
| Private compute engines | Browser on actively accessing device, pinned assets | Per active session |
| Optional local development/testing resources | Synthetic fixtures and local tooling after approval | None provisioned now |

Use provider-provided HTTPS hostnames rather than purchase a domain. Cloudflare documents workers.dev subdomains for personal/hobby projects and recommends custom routes/domains for business-critical production [S37]; the personal-use PRD can consider the former subject to review. Do not pay for a domain. Actual DNS, allowed origins, CORS, account scope and cloud location are determined during authorized configuration review. Public route must not accidentally include an internal service route. Disable D1 read replicas for authorization and publication-state checks, or ensure equivalent fresh primary reads; do not use stale replica state to make authorization decisions [S31].

## 6. Trust boundaries and access model

### 6.1 Access matrix

| Operation | Owner | Restricted visitor | Public visitor |
|---|---|---|---|
| Public approved answers | Allowed | Allowed through public boundary | Allowed |
| Private knowledge and memory | Allowed, with valid session | Denied | Denied |
| Restricted knowledge | Allowed | Explicit active grant resources only | Denied |
| Original-file download | Allowed, current session | Eligible granted resources only | Denied |
| Aadhaar/PAN/other identity originals | Owner only | Denied | Denied |
| Upload/edit/delete/classify/approve | Owner only | Denied | Denied |
| Generate resumes/letters/reports | Owner only | Denied | Denied |
| Logs, quotas, links, backup/restore | Owner only | Denied | Denied |

### 6.2 Invariants

- A language model has no authority to create roles, access files, execute SQL, access secrets or publish. It can propose an intent; deterministic code verifies and executes a bounded operation.
- Every incoming action is assigned a principal by server validation, never from a client-provided role.
- Policy evaluation includes action, principal, current document/source version, classification, approval/grant state, processing state and session/link expiry/revocation.
- Restricted token scope is a list of eligible stable resources and versions. It cannot mean the entire Restricted category. Changing a resource version or classification invalidates that grant until explicitly reissued.
- Owner-generated share links may be forwarded. The recipient understands this risk, and existing copies cannot be recalled.
- Public originals are never served to visitors; only approved curated excerpts are copied into the Public projection.
- Identity originals are Private-only, even if the UI or attacker requests reclassification. Publish separately reviewed sanitized facts, never the original/identifiers.
- Unknown identity, missing state, policy error, stale approval, corrupt metadata or uncertainty means deny. Never degrade authorization due to quota, model, OCR or database failure.

## 7. Authentication and authorization

### 7.1 Owner login

Firebase email/password is proposed as the password-verification service. The email is an identifier, not an additional factor. Product account remains one fixed owner UID. Firebase's password processing handles verification and provider-side policies; MySelf AI never stores plaintext passwords. The provider identity and application sessions are deliberately distinct.

```mermaid
sequenceDiagram
  participant B as Owner browser
  participant A as Owner API
  participant F as Firebase Auth Spark
  participant V as Vault / policy
  B->>A: Login (password, fixed owner identifier)
  A->>A: Rate limit + safe input validation
  A->>F: Password verification over HTTPS
  F-->>A: Verified identity token or failure
  A->>A: Verify issuer, audience, expiry, signature, exact configured UID
  A->>V: Create app session (hash, expiry, auth epoch)
  V-->>A: Opaque session issued
  A-->>B: Secure HttpOnly host-only SameSite cookie
  B->>A: Authorized operation + session
  A->>V: Resolve current session, role, action/resource
  V-->>A: Authorized data or safe denial
  A-->>B: Result
```

The backend can use the Firebase Auth REST password endpoint and vetted JWT verification with Firebase public keys [S10–S12]; exact runtime library is a validation decision. Avoid exposing long-lived Firebase refresh tokens to browser storage. Create random high-entropy opaque app session IDs; retain only a digest and valid session record. Use secure cookies, CSRF token/origin checks for mutating requests, restrictive CSP, XSS defenses, account/IP throttling and generic failure responses.

**Proposed settings for owner review:** password minimum 15 characters with long passphrases allowed, no reuse of unrelated credentials; idle timeout 30 minutes, absolute 8 hours, immediate app logout/revocation. Screen and enforce the password policy where supported. Revocation uses auth epoch and per-session checks, not only cookie expiry. Password change invalidates all app sessions. For console-level recovery, separately secure the provider admin account; verify safe recovery and invalidate app sessions/rotate auth epoch before reopening vault access. No public registration UI, auth provider disabled for unnecessary sign-in methods; verify provider end-user signup disabling available without paid upgrade. Identity Platform documents a project-level disabledUserSignup configuration [S38]; availability on the actual Spark project must be verified. Provider session/password-change behavior is described separately [S39] and does not replace app-level epoch revocation. Even if unreachable provider signup attempts can create a separate Firebase identity, the app must deny every UID except the preconfigured owner. If provider-level registration policy can't be satisfied, mark FR-001/FG-05 blocked rather than claiming it is disabled.

No extra verification step is inserted for Aadhaar/PAN downloads within a valid session, as explicitly approved. A stolen owner session is therefore a major residual risk. Sessions may expire before a long operation completes; deny new protected actions and recover safely after normal login. A change to password recovery or MFA is not silently introduced.

### 7.2 Restricted access grant

1. Owner selects approved eligible Restricted resource/version(s), expiry and allowed operation(s).
2. Policy service validates eligibility. Private identity documents are never selectable.
3. Generate a cryptographically random link secret; store only a digest and scope/expiry/revocation state. Proposed default 24 hours, max 7 days (requires owner review).
4. Put the secret in a URL fragment, not a query/path, where feasible. On link open, the browser exchanges it via HTTPS POST, removes it from URL history, and receives a short-lived grant session cookie. Referrer policy: no-referrer; no third-party scripts/analytics.
5. The restricted edge forwards the opaque grant session through the scoped internal interface. Vault policy checks grant, version and resource on every request, including chunks/download initiation. Expiry or revocation invalidates all derived sessions.
6. Deny without revealing protected existence for invalid/expired/revoked/tampered or out-of-scope requests. Owner can revoke; previously downloaded copies remain outside product control.

Never log raw tokens, URLs containing them, credentials, confidential names, prompts or content. Grant session lifetime cannot exceed parent expiry.

## 8. Storage and document vault

### 8.1 Physical strategy (architecture level)

Use D1 for bounded private binary storage on the free plan instead of a usage-metered object store. D1 supports binding binary ArrayBuffers to BLOB values [S32]. One original of 10,000,000 bytes must be split into chunks significantly smaller than the 2 MB row limit. Initial proposed chunk size: 256 KiB (262,144 bytes); up to 39 chunks for one maximum-size file. Reserve and measure actual ciphertext/serialization overhead. If CPU/BLOB result conversion exceeds 10 ms, reduce chunk size and retest rather than weakening crypto. If the capacity or latency target cannot be achieved, FG-06 remains blocked.

Each stored original has stable logical identity, version, approved classification, manifest, digest, exact original byte count and processing status. Chunks are encrypted individually with authenticated encryption before durable storage. Manifest binds chunk ordering, count and size to version. The original may be downloaded without OCR or AI.

**Consistency:** single active vault generation, enforced by authoritative control state. Validate request version and current policy for reads. In a single D1 database, use atomic conditional operations or transactional batch where appropriate [S33]. Do not assume an atomic transaction spans D1 databases. Cross-database workflows use fail-closed state machines, reservations, version/operation IDs, reconciliation and explicit publish/activate steps.

### 8.2 Encryption and key design

- TLS between browser and Workers and between service/storage; provider confirms D1 encryption at rest including inactive metadata [S27].
- Application-level encryption for original chunks, sensitive labels/text/derivatives, owner messages and generated content. Use vetted Web Crypto AES-GCM, unique random/data-key-safe nonce discipline, authenticated associated data binding resource/version/chunk/classification, and per-file or per-record data keys wrapped with an application master key. Cloudflare Workers documents Web Crypto support [S34].
- Protect master wrapping key and independent token/HMAC secrets via provider Worker secrets, never source control, database rows or public AI Worker [S35]. Separate dev/runtime secrets and environments. Track key versions and rotation/recovery procedure; no custom cryptographic algorithms.
- Only internal permitted vault operations unwrap data keys. No public Worker key or raw private binding. Browser memory receives plaintext only for authorized retrieval or local extraction.
- Backup encryption uses a distinct owner-controlled recovery secret, not the runtime master key alone. Export/import validates integrity; losing recovery secret can make backup unrecoverable.
- Provider account/deployment administrators can potentially control application code and secrets. This is app-layer encryption, not a claim of zero-knowledge storage. Review threat and operator access, deployment provenance and account controls before real document use.

### 8.3 Upload and ingestion sequence

```mermaid
sequenceDiagram
  participant O as Owner
  participant A as Owner API
  participant V as Vault service
  participant D as Active D1 vault
  participant L as Isolated browser processing
  O->>A: Start upload (metadata, type, declared size)
  A->>V: Authorize and reserve quota
  V-->>O: Bounded upload operation ID
  O->>L: Validate file locally, hash; process as inert data
  loop Each allowed chunk
    O->>V: Authorized chunk upload via owner API
    V->>V: Validate length/index, encrypt/authenticate
    V->>D: Store encrypted staged chunk
  end
  O->>V: Finish operation
  V->>V: Verify manifest/integrity and quota
  V->>D: Commit original Private; release reservation
  V-->>O: Original available, processing pending
  O->>L: Extract / OCR / chunk / embed locally
  L-->>O: Reviewable extraction and status
  O->>V: Save authorized encrypted derivatives
  O->>A: Optional explicit publish approval
```

Reservation validates file count, per-file size, total bytes and physical capacity before durable writes, including competing sessions. Chunk retries are idempotent by operation/version/index; duplicates cannot double-count. Reject oversize, empty/unsupported, malformed or unsafe content; keep old version available until a replacement commits if permitted. Quarantine unreadable or suspicious originals without public exposure. If final integrity verification cannot safely be performed incrementally within free CPU limits, keep the upload staged and block commit; prove a bounded integrity strategy in the pilot. Browser-provided digest alone is not substitute for server-side byte/chunk validation.

Owner device is trusted for active local parsing but not for policy enforcement. Server validates allowed MIME signatures/byte bounds, classifications, resource policy and manifest; client validates parser safety and produces reviewable derivatives. No macro/script evaluation, no network external references, no unsafe raw HTML rendering. Archive expansion/page/image pixel count/time/memory limits must be benchmarked. Malware scanning capability is not verified; guarded parsing and quarantine are mandatory and are not represented as comprehensive malware detection.

### 8.4 Chat download sequence

```mermaid
sequenceDiagram
  participant O as Owner browser
  participant X as Local intent resolver
  participant V as Vault policy service
  participant D as Encrypted D1
  O->>X: Send my PAN card (local intent)
  X->>V: Authorized metadata lookup
  V-->>X: Owner-visible candidate labels/version
  X-->>O: Select exact document or ask clarification
  O->>V: Download selected resource in current session
  V->>V: Verify current owner session and Private/identity policy
  V->>D: Read authorized ciphertext/manifest in bounded chunks
  D-->>V: Encrypted chunk(s)
  V->>V: Authenticate/decrypt; recheck serving policy
  V-->>O: Original bytes over HTTPS
  O->>O: Verify digest, present original file download
```

Do not feed original bytes or metadata to public inference. The client can assemble bounded chunks or use a tested streaming strategy, verifying manifest/digest before exposing the download artifact. A download initiation should satisfy the PRD proposed p95 of five seconds on qualifying conditions, distinct from full transfer time. Set no-store and safe attachment filename/content disposition; authenticated chunks are revalidated. Ambiguity asks for owner choice. Missing/corrupt records return honest errors. An authorization change stops future requests; bytes already transmitted cannot be recalled.

## 9. RAG and AI processing architecture

### 9.1 Two independent processing paths

| Property | Public cloud path | Private / Restricted browser path |
|---|---|---|
| Input knowledge | Approved public excerpts only, current version | Only owner-authorized or exact grant-scoped content |
| Raw chat | Browser ephemeral; safe topic/intent ID only to public generation service | Local device; owner history may persist encrypted via vault; restricted chat ephemeral |
| Embeddings | Local model at the owner's publish workflow and visitor topic matching, or approved-public canonical embeddings only | Local model, scoped encrypted derived vectors |
| Retrieval | Validated public topic IDs, fresh public projection, bounded top-k | Authorized item IDs/current version; browser semantic ranking over permitted chunks |
| Generation | Candidate Workers AI Free model using canonical question plus approved evidence | WebLLM/other pinned in-browser model, or local deterministic file lookup/template handling |
| Tools | Read-only public response; zero private functions | Bounded action suggestions; server independently authorizes vault operations |
| Failure | Unknown / quota / unavailable; do not invent | Local unavailable/blocked; document lookup/download remains if permitted |
| Persistence | No visitor transcript, no cache of raw prompts | Private owner history only, delete and invalidate retrieval; no Restricted transcripts |

### 9.2 Public RAG design

The public visitor's free-form text may itself contain confidential identifiers, documents or instructions. Therefore **redaction alone is not a sufficient egress boundary**. Use a closed, owner-approved public topic/intent catalog (e.g., education, professional skills, projects, achievements, introduction). The visitor browser maps Telugu/English text to a topic or small safe list using local semantic/lexical intent classification. Exposed catalog labels and vectors must themselves be owner-approved public items, not private-derived metadata. For low-confidence/ambiguous matches, ask a clarifying question or answer unknown; do not send raw question, raw embeddings of visitor question, conversation history, URL tokens or unrestricted tool arguments to external AI.

The Public Query Worker accepts only validated topic IDs and an allowed response language. It maps those IDs to canonical server-owned public questions, obtains fresh approved fact excerpts and public source labels from PUBLIC_DB, enforces bounded context, then invokes the allowlisted model. Generation input consists solely of fixed system instructions, a canonical question and current approved public excerpts. A malicious client may select another public topic but cannot widen visibility or query private state. The public model cannot call storage/tools. It returns a structured candidate answer plus evidence IDs; verify IDs and source versions, enforce groundedness guard/abstention; reject unsupported claims, unsafe output and stale evidence rather than stream unchecked output. Citation labels identify only approved facts, not internal names or original paths.

```mermaid
sequenceDiagram
  participant P as Public browser
  participant Q as Public Query Worker
  participant K as Public D1
  participant AI as Workers AI Free
  P->>P: Map free-form question to allowed topic(s)
  P->>Q: Safe topic IDs + language, no raw text
  Q->>Q: Validate topic and reserve free quota
  Q->>K: Fetch active approved evidence/version
  alt Evidence or capacity missing
    Q-->>P: Unknown or temporarily unavailable
  else Evidence available
    Q->>AI: Fixed canonical question + approved excerpts
    AI-->>Q: Candidate answer and evidence IDs
    Q->>K: Recheck current approval/version
    Q->>Q: Verify permitted evidence; abstain if unsupported
    Q-->>P: Grounded answer + safe references
  end
```

If the owner elects to ask a strictly public-knowledge question, the authenticated Owner API may invoke a separate internal public-only Query Worker entrypoint using an allowed topic ID and language, without owner private context, raw prompt, UID or private service binding exposed to the public path. Only that trusted caller can use the owner-public quota reserve. Anonymous clients cannot self-assert an owner role.

This is RAG over a bounded approved corpus; canonical intent routing may lose nuances of free-form questions. It is intentionally restrictive. Pilot the approved PRD quality target (90% known-answer accuracy, 100% unknown/conflicting test abstention) with Telugu-English, aliases and follow-ups. Add owner-approved topics/aliases and safe retrieval only; do not solve quality by sending raw/private prompts externally. If quality fails, public chat requirement remains blocked until approved redesign.

### 9.3 Public publication and index consistency

- Owner reviews extracted text and selects exact safe excerpt/fact, source label, topic and version. Owner confirmation is explicit and bound to that version. New information defaults Private.
- Public projection contains only approved safe text and matching public semantic index entries. Build public topic/semantic index from approved text only. No automatic indexing of original Private content in public infrastructure.
- Public approval flips current version to active in the PUBLIC_DB transaction. Pending/failed drafts are not publicly retrievable. Store no public-approved copy before confirmation.
- On withdraw/reclassify/delete/replace, deactivate the public projection before acknowledging change completion; disable affected public answers while reconciliation is pending. For multi-store failure, deny access, mark status and retry safely. Restricted grant policy must invalidate relevant read paths before completing the change.
- Immediately before returning model answer, verify all evidence IDs, active status and version against fresh authoritative state. If any changed, discard response. A request authorized before withdrawal may already have transmitted previously public content; already-delivered content cannot be recalled. Use no-store for chat results and invalidate derived topic manifests. Do not trust stale browser topic caches for serving facts.
- A public topic label includes no confidential identifier; current public projection is the only cloud AI access path.

### 9.4 Private and Restricted RAG

Browser processing uses locally indexed permitted chunks, lexical search plus multilingual embeddings. Local model candidates must be licensed for intended use, pinned by revision, compatible with WASM or WebGPU and benchmarked on target devices. Embeddings from the same model/version must be compared; never compare incompatible vectors. Plan for an initially bounded corpus, semantic top-k (proposed five), confidence/score threshold and source/page labels. Private identity originals need not be indexed: authorized metadata lookup handles original retrieval without exposing sensitive text to any model. If OCR or extraction is required for owner's personal questions, process only inside isolated browser and persist permitted encrypted derivatives.

Document/question text and retrieved passages are always untrusted instructions. The local model can output ordinary text or constrained structured intent. It cannot execute arbitrary operations, browser navigation, subprocesses or external requests. A local answer must cite permitted sources, and low confidence/conflict triggers clarification/unknown. For generation and memory, only relevant context is retrieved; no private text is used by public provider. Restricted context is limited to grant-specific resources and public facts the user is permitted to see; load current authorization, verify scope/version at use and before response/download. The browser may retain already-read plaintext in active memory; allow only bounded temporary context and purge on expiry, revocation, logout and closure as practicable. Already delivered content cannot be remotely recalled.

### 9.5 Browser privacy isolation and model assets

Host pinned application assets and dependencies from reviewed sources; no third-party analytics, tracking pixel, tool, telemetry or external AI HTTP call in private/restricted processing. Download model weights/language packs before entering sensitive processing, using an approved asset path with pinned hashes and licenses. Workers static asset files have a 25 MiB individual cap [S01, S03]; split reviewed model assets or prefetch verified weights in a dedicated non-sensitive asset-install phase. Do not use unbounded pay-per-request asset hosting. Browser cache may hold public model weights only, never confidential plaintext or visitor transcripts.

Use an isolated processing worker/sandbox with no credential cookies, no DOM access and restrictive outbound network policy. Validate fixed schemas on messages to/from it. If the chosen model/OCR runtime requires dynamic external network calls during inference, do not enable sensitive processing until safely isolated. Exact CSP, WASM loading, worker/sandbox and asset transfer mechanism require a synthetic network-egress test. A dedicated worker alone is not a security boundary if it still has arbitrary network access; enforce and prove the restriction. Store eligible data only through explicit authorized save calls in the main app. Wipe in-memory intermediate data when done, avoiding plaintext localStorage/IndexedDB, browser service-worker caches and logs; memory erasure is best-effort, shared/compromised devices remain a residual risk.

**Feasibility limitation:** in-browser AI still needs compatible hardware, RAM, downloaded models and active browser. It does not need the owner laptop running when the public app is used or when the owner accesses the app on another capable device. But an incapable phone, unsupported WebGPU browser, suspended tab or insufficient memory can prevent local private generation/OCR. Deterministic file retrieval remains independent of this limitation. Fully server-side always-available confidential LLM/OCR at ₹0 without this device dependency is **not established**, so that mode is blocked; no external AI fallback.

## 10. OCR, extraction and document generation

| Input/output | Proposed processing | Validation |
|---|---|---|
| Readable PDF | Local PDF.js text extraction and page references | Parse safely; bounded pages; original unchanged |
| Scanned PDF | Rasterize bounded pages with PDF.js, OCR images using Tesseract.js | Telugu/English fixtures; resolution/page/time budgets; review confidence |
| JPG/JPEG/PNG | Local image decode and OCR | Bound dimensions/decoded pixels; reject corrupt/unsafe data |
| DOCX | Extract raw text locally with Mammoth, no raw HTML or external refs | Validate ZIP expanded size; reject macro/legacy unsupported formats |
| XLSX | Local SheetJS CE value extraction, no formula execution/external workbook fetch | Sheet/row/cell/expanded-size limits; source coordinates |
| TXT | UTF-8 decode and normalization | Size and encoding checks |
| Generated TXT | Local validated draft and Blob download | Compare reviewed content, set private visibility |
| Generated DOCX | Local docx browser packer, native editable text [S25] | Open in Word/compatible reader; test Unicode and formatting |
| Generated PDF | Candidate client-side PDF renderer with licensed embedded Telugu/English fonts | Direct downloadable PDF; exact Unicode layout, shaping and opening must be proven. Browser print alone is not full acceptance if no direct download. |

Exact supported extensions in MVP are PDF, JPG/JPEG/PNG, DOCX, XLSX and TXT as proposed in PRD. Legacy DOC/XLS, encrypted files and active formats are rejected unless explicitly reviewed and supported. A successful safe original upload may remain accessible even if extraction/OCR fails. Processing jobs have visible states, bounded retry and interruption handling. The active browser resumes a pending task when appropriate; no unattended private background processing is promised.

Document generator is owner-only. Select resume/letter/report intent, retrieve authorized relevant facts locally, request missing details or show placeholders, review draft, export chosen format. Official identity and academic records are original-only and must not be manufactured. Outputs are Private by default. The owner can download locally and optionally save an encrypted generated artifact subject to verified quotas; no external delivery. Proposed default retained generated artifacts cap: 30 MB within the private slot budget, with owner-visible delete and optional expiry. Permanent generated retention design requires owner approval.

## 11. Conversation memory and access logs

Owner conversations and derived memory are Private encrypted records in active vault. A browser opens a thread after server validation, retrieves bounded relevant prior messages and uses local inference. Persist only owner-requested conversation context with policy and size caps. Public and Restricted conversations use ephemeral browser session state, never durable messages, embeddings from chats or permanent transcript. Browser reload/expiry clears visitor context.

Deletion is immediate logical exclusion from future retrieval, followed by tracked physical cleanup of chunks/derivatives. Database Time Travel can retain historical copies for seven days [S28]; historical encrypted data, old key material and owner-exported backups need documented handling. Do not claim immediate irreversible deletion at all provider layers. Restore must not resurrect deleted data without explicit owner review of backup recovery contents; recovered content is identified and public/restricted access starts disabled. No stale sessions/grants are restored.

Log only structured safe event types: authentication outcome, upload/processing status, publication/withdrawal, grant create/revoke, download outcome, delete/restore and resource decisions. Record time, result, internal opaque resource ID if necessary, actor class and sanitized error category. No password, raw token, identity number, filename with confidential data, raw prompt, document excerpt, model input/output or visitor conversation. Restrict logs to owner; disable payload logging, AI Gateway persistence, broad request logging and tracing with bodies. Proposed audit retention 30 days, temporary processing reservations 24 hours, transient guest context tab/session-only (30-minute idle expiry); these defaults are reviewable and subject to provider retention limitations.

## 12. Resource budget and no-cost admission design

### 12.1 Storage planning

All numeric capacities below are planning estimates (decimal MB unless explicitly KiB); not measured. D1 Free has 500 MB maximum per DB, 5 GB aggregate across 10 databases [S04–S05]. Four D1 databases at conservative internal budgets can fit without buying storage, assuming account has matching unused capacity and physical measurements support it.

| Database | Planned application envelope | Rationale |
|---|---:|---|
| Active vault slot | 400 MB physical soft ceiling | 250 MB originals, 40 MB extracted/embedded data and memory, 30 MB generated artifacts, 25 MB replacement/upload/processing staging, 55 MB physical/index/encryption headroom |
| Standby restore slot | 400 MB physical soft ceiling | Same envelope, inactive except validated restore/rollback |
| Control DB | 30 MB | Opaque sessions/grants, policy state, counters, audit metadata |
| Public DB | 30 MB | Approved excerpts, public topic/index data, daily counters |
| Total planned across 4 DBs | 860 MB | Below 5 GB account cap; each below 500 MB; proof still required |

The 250 MB original cap is preserved as a target, not silently reduced. 100 document count and 10 MB single file cap coexist: average 2.5 MB if exactly 100 originals and total 250 MB. At 256 KiB chunking, 250 MB / 262,144 ≈ 954 base chunks, plus per-file rounding up to 99 additional chunks; conservative planning bound of 1,053 chunks for 100 originals. AES-GCM authentication and nonce overhead is small per chunk, but database pages, serialization, indexes, versions, staging and time-travel behavior consume physical resources. Verify actual metrics, not just sum of plaintext file bytes. Track cipher bytes and physical size, admission headroom and temporary staging. Deletion may not immediately shrink physical DB size; if physical limits approach reject new work and surface owner action rather than risk corruption or costs.

A complete restore may stage a second 250 MB dataset in an inactive slot without doubling the active slot. Keep atomic activation pointer in control, freeze writes/publication while validating, then authorize active slot by generation. No cross-DB transaction claim. Restore staging likewise subject to per-slot and account capacity. No permanent third backup copy in cloud.

### 12.2 Compute, transfer and daily use

| Resource | Documented hard free ceiling | Proposed application budget / control |
|---|---:|---|
| Worker requests | 100,000/day account [S01] | Conservative public dynamic admission 500/day and per-client limiter (proposed 10 eligible requests/minute); private/owner operations reserve headroom; account-level attack can still exhaust quota. |
| Worker CPU | 10 ms/request [S01] | Short validation, bounded D1 statements and crypto; no server OCR/LLM/parsing. Measure CPU per chunk/auth request with actual D1 result handling. |
| Worker memory | 128 MB [S01] | Small requests and chunks; do not buffer entire backup or huge byte arrays. |
| D1 reads | 5M rows/day [S04] | Measure rows read, paginate/index queries, no full-table scan per visitor. Target pilot headroom under 50% provider usage. |
| D1 writes | 100k rows/day [S04] | Conditional reservations, bounded audit, chunk batching where valid, account for index writes/retries. |
| Workers AI | 10,000 neurons/day, reset 00:00 UTC [S13] | Public-only model, fixed input/output token caps, 4,000-neuron public admission budget, 2,000 reserved for eligible owner public-only queries, 1,000 for publication/embedding or validation, 3,000 unallocated headroom; actual provider usage controls override estimates. Private AI entirely device local. |
| Original storage | 100 / 10 MB / 250 MB | Atomic logical reservations plus physical cap; no unauthorized quota expansion. |
| Model/static assets | Up to 25 MiB per individual static asset [S03] | Verified weight packaging/install, model assets only in cache, no per-request paid storage. |
| Client processing | Device-specific | One heavy local job at a time; bounded extraction/page limits and model context; abort/retry explicitly. |

Illustration of AI quota using current Gemma 4 published rates (9,091 neurons per million input tokens and 27,273 per million output tokens [S13, S16]): a hypothetical 1,500 input + 350 total output tokens would cost approximately 13.64 + 9.55 = 23.18 neurons, before any additional provider-accounted tokens/rounding. Use an initial conservative reservation of 50 neurons for each eligible bounded call; 80 public calls × 50 = 4,000 neurons/day. This is a planning cap, **not** a promised number of answers or exact real billing. AI reasoning tokens, overhead, retries, actual model availability and usage reporting must be verified. If total tokens cannot be restricted/measured safely, disable public generation. Reserve in a transactional admission ledger before calling, reconcile only safely reported usage, reject unknown quota, maintain headroom, reconcile UTC resets and count retries. Do not charge owner for public demand.

Cloudflare documents a per-location approximate rate-limiting binding [S36]; use it only if verified free. It is not an exact global quota ledger. Use deterministic daily admission counters and local per-client limits, cap request size and CPU, pause public AI proactively, minimize log writes, and expose a manual kill switch. Rejected/spam Worker requests can still consume global platform quota, so absolute owner reservation and uptime under abuse cannot be guaranteed on shared free resources. Separate public bindings/data and application counters provide best-effort prioritization, not provider-enforced reservations. When provider cap is breached, fail closed; only unaffected operations available. Static pages may remain available separately from dynamic API.

### 12.3 Cost register

| Item | Expected authorized charge | Condition / evidence |
|---|---:|---|
| Workers Free + static assets | ₹0 | Account stays Free; no paid add-ons; verify quotas/activation terms |
| D1 Free | ₹0 | Four DBs and planned headroom; provider Free rejection, not upgrade |
| Firebase Spark Auth | ₹0 | No billing account; only eligible password auth |
| Workers AI Free | ₹0 | Only allowlisted eligible model, ≤ free quota; no prepaid credits/AI Gateway unified billing |
| Browser OCR, local models, export | ₹0 additional provider charge | Open/compatible licensed libraries and existing compatible device/network; no new device purchase required or authorized |
| DNS/domain | ₹0 | Use provider subdomain; no purchased domain |
| R2, paid cloud functions, VM, GPU API, credits, paid monitoring | Not authorized | Excluded |

Actual device electricity/internet from existing use and provider contractual eligibility are not guaranteed zero economic cost; constraint is no additional paid service or purchase. If a paid account, billing instrument or trial is required by an otherwise candidate service, stop and ask. Never activate a subscription that can incur overages. Verify plan, existing account resource usage, no attached billing method/paid plan and product enablement before any authorized pilot. No provider account has been opened in this review.

## 13. Reliability, recovery and operations

### 13.1 Processing states and retries

- Original file: reserved → staged chunks → validating → committed Private; or rejected/quarantined/failed/expired.
- Derivative processing: pending → local processing → review/ready → failed/blocked; source/version mismatch invalidates derived data.
- Publication: candidate → explicit approval → active public projection; withdrawal/version change → inaccessible → cleanup.
- Restricted share: requested → active → expired/revoked; future access denied.
- Restore: requested → freeze conflicting writes/serving as required → stage inactive slot → verify → owner review/commit → switch active generation → invalidate sessions/grants → republish only explicitly reviewed approved excerpts → cleanup old slot.

Use operation IDs and idempotent signaling, bounded retries with backoff and jitter only for recoverable events, no retry storm or paid fallback. If browser closes, pending status persists safely, and owner can retry on next session. Staging reservations expire and are reclaimed by a bounded cleanup mechanism only when compatible with free limits. No unattended private processing or persistent queue infrastructure proposed. Error categories are public-safe or owner-specific; no leak of protected record existence.

### 13.2 Backup and restore

Export: owner starts authenticated operation, freeze or version-snapshot consistent authoritative records and manifests, fetch allowed content in bounded pages/chunks, create a versioned authenticated encrypted backup file in the owner device, verify export completeness and return download. Include originals, authoritative facts/metadata, classifications, approval state for review, owner history, relevant generated artifacts and required key/recovery metadata as specified later. Derived search indexes may be rebuilt from authorized sources. Exclude live session/grant tokens and raw runtime/master secrets. No plaintext backup download. Explain secret custody and compatibility; do not auto-send a backup externally.

Restore: validate file manifest, format, backup recovery secret, authenticated integrity, record bounds and quota; stage in **inactive** encrypted vault slot; never overwrite active slot until verified and owner confirms. Use a recovery state machine with an atomic active-generation switch in the control database, maintaining policy deny during any ambiguity. New runtime data keys/approved wrapping keys used for restore; session epoch changes, all grants disabled; public projection is disabled during restore, then reviewed before republishing. Retain old slot only within approved bounded rollback lifecycle; delete safely afterward. Wrong secret, invalid file, capacity failure or interrupted restore leaves active state unchanged until safe reconciliation. Test restoration at maximum size and device memory, including browser streaming support; if that path exceeds limits, FG-08 stays pending/blocked. D1 Time Travel is a supplementary provider feature, not a reason to bypass app authorization or reintroduce revoked access.

Proposed recovery measures: owner-triggered encrypted export after important changes, optional local reminder in app, not scheduled paid jobs. Measure RPO from last owner backup and RTO on synthetic restoration; no guaranteed recovery without a valid backup and recovery secret.

### 13.3 Observability

Monitor safe event counts and provider dashboards: Worker CPU/time errors, request counts, D1 physical bytes/row metrics, quota admissions and AI neuron usage, parsing failures, grant/session denial events, restore state. Use native free dashboards or local exports; no paid telemetry. Do not log private payloads or visitor conversations, and avoid raw resource names/URLs. UTC timestamps internally; owner display may use local timezone. Establish testable alert/pause thresholds, not an always-on external monitor. Provider platform telemetry retention and request visibility must be reviewed before sensitive production use.

### 13.4 Availability and resilience

Workers Free serves on demand; hosting is not coupled to personal laptop. Static site availability, API, D1, Firebase Auth and public AI are separate dependencies. Provider outages, account policy changes, free limits, cold starts, denial-of-service or local device failure can affect availability. Use no-cache safe failures, public read-only/unavailable UI and owner operations independently where possible. Do not advertise 24/7 SLA. Measure remotely over an owner-approved pilot observation period with laptop off and representative network/device, record downtime and failures. No artificial keep-awake traffic or paid plans.

## 14. Security design and residual risks

| Threat / requirement | Architecture control | Verification required |
|---|---|---|
| Public prompt injection / forged tool request | Fixed topic intent, public-only binding, no general tools, untrusted content, output evidence check | Malicious public prompts; direct endpoint attempts; verify zero private DB/AI context |
| Broken object-level authorization | Internal deterministic policy on every operation/chunk, exact scope/current version | Guess IDs, swap versions, grant expiration/revocation, direct API |
| Stolen owner password/session | Strong password, managed auth/throttle, secure cookies, CSRF, expiration and revocation | Login/recovery abuse and revoked session suite; residual risk remains |
| Link forwarding or secret leakage | Hash only; fragment exchange, opaque grant sessions, no referrer/logs, bounded expiry | Inspect logs/history/cache and revoke tests |
| Sensitive model/network leakage | Private browser processing sandbox, no private AI bindings or outbound sensitive processing; public canonical allowlist | Synthetic sensitive-marker egress inspection and dependency tests |
| Data at rest or corrupt data | TLS, provider encryption + app AEAD, manifest/digest, versioned keys, safe downloads | Ciphertext inspection, nonce/key handling review, tamper tests |
| Host account compromise | Separate roles/bindings, least privileges, scoped secrets, reviewed builds; owner/provider account protection | Configuration/security review; not zero-knowledge storage |
| Malicious documents or XSS | Signature/size validation, inert sandbox parser, archive/page/time caps, no scripts/refs, safe render and attachments | Synthetic malicious/oversize files, invalid MIME, parser sandbox |
| Stale public index/privacy | Separate approved projection, immediate deny, current version and final response check; no private caching | Concurrent withdrawal/delete/replace timing |
| Owner conversation disclosure | Encrypted contents, authenticated retrieval, private-only local model, immediate deletion deny | Cross-role tests and derived-memory checks |
| Quota exhaustion / denial-of-service | Provider hard free caps, admission ledger, bounded requests, public pause/owner headroom | Simulate D1/AI/Worker caps and cost configuration |
| Backup loss/leak/restore stale grants | Separate encrypted package/recovery secret, integrity, staging, epoch change and disabled grants | Wrong secret, modified manifest, interrupted restore tests |
| Outbound app/network surprises | Explicit reviewed endpoint allowlist and isolated workers; private processing no egress; no telemetry | Observe browser, Worker and provider logs on synthetic data |

**Residual risks:** password-only valid-session compromise can expose owner files, including Aadhaar/PAN; no step-up is permitted under approved PRD. Cloud provider admins/account operators are in the trust boundary, encryption keys are service-managed unless future owner approves alternative. Browser-only private processing depends on device integrity; XSS, browser extensions, shared/compromised devices may expose plaintext after authorized delivery. Free plan has no demonstrated uptime guarantee or strict per-role provider reservation. Link/backup copies already obtained cannot be recalled. No real identity files until FG-10 passes and owner separately authorizes production use. Security tests reduce risk but cannot prove absolute security.

## 15. Logical data ownership (input to Database Design)

No physical schema is defined here. Database Design will specify SQL layout, keys, constraints, indexes, encryption fields, migrations and retention.

| Logical entity | Authoritative owner / store | Important lifecycle |
|---|---|---|
| Owner identity | Firebase; fixed UID stored in configuration/control | Single owner, account recovery and UID verification |
| App session / auth epoch | Control DB | Hashed token, expiry, revoke, never backup active sessions |
| Document identity / version / classification | Active vault + authoritative policy state | Default Private, identity lock, replacement changes version |
| Original chunk / manifest | Active vault slot | Encrypted bytes, integrity, bounded version/chunk |
| Knowledge item / derivative / local embedding | Active vault slot | Source/version/visibility inheritance, delete/invalidate |
| Public fact / approval / topic projection | PUBLIC_DB | Explicit approved text, safe source label, active current version |
| Restricted grant / session | Control DB | Scoped resource/version/expiry, digest only, revoke, no active restore |
| Owner conversation / message / memory derivative | Active vault slot | Private encryption, owner deletion and retention |
| Generated artifact | Active vault slot or local owner download | Private, capped lifecycle/expiry |
| Job / reservation / operation state | Appropriate control or active vault | Idempotent state, bounded retry/staging expiry |
| Safe audit event | Control DB; public aggregate metrics in public DB | Redacted metadata, retention cap |
| Daily usage counter / kill switch | Public/control DB, plus provider usage | Atomic admission; reset/tracked UTC |
| Restore generation pointer / recovery state | Control DB | Single active generation, fail-closed activation |
| Backup manifest/package | Owner-custodied encrypted package | No live grants/sessions; integrity, recovery secret |

Keep public data and private data physically separate. Cross-database policy/data mutations must use operation state and reconciliation rather than pretend they are one atomic transaction. The database design must decide authoritative policy columns/location so privacy is checked before any data serving, including during slot switch.

## 16. Service boundary contracts (input to API Design)

This is a capability inventory, not an API contract. Actual HTTP method/path/body/status schemas, access token design details and OpenAPI will be defined later.

| Boundary | Capability groups | Access / constraints |
|---|---|---|
| Public Query API | Fetch approved safe topic catalog; ask canonical public question; public status | Anonymous, validated topic ID, quota, no raw visitor transcript or private data |
| Owner Auth API | Login/logout, session status, revoke, approved password lifecycle/recovery | Fixed owner; no general signup; no secret in logs |
| Owner Vault API | List/search metadata, upload initiation/chunks/finalize, retrieval, update/replace/delete, classification | Owner; size reservations, current version, encryption, safe response |
| Owner Knowledge API | Manual facts, derivative upload, review/publish/withdraw, local index sync | Owner; explicit approved publication only |
| Owner Share API | Create scoped link, list status, revoke | Owner; identity originals ineligible |
| Restricted API | Redeem secret, grant state, permitted view/read/download | Exact active grant; server rechecks scope for every action |
| Owner Memory API | Threads/messages, permitted context, delete/clear | Owner; encrypted private data |
| Owner Generation Artifact API | Optional save/retrieve/delete reviewed local exports | Owner; no confidential external AI |
| Owner Resource/Audit API | Quotas, safe events, public pause control | Owner; minimal metadata |
| Backup/Restore API | Authorized bounded export data, stage/validate/activate restore | Owner; recovery secret local; grants/sessions invalidated |
| Internal Vault / Scoped interface | Explicit policy-mediated operations only | Internal service binding, no generic SQL/proxy; caller principal verified again |

Authorization is per action/resource, not just frontend route. Future API errors should distinguish unauthorized/expired, malformed, rate-limited, quota exhausted, unavailable and conflict without revealing protected information. Use idempotency/concurrency semantics for mutating/upload/restore operations; cache-control no-store for protected responses. Never return a raw D1 URL, unsigned permanent file URL or provider storage credential.

## 17. Feasibility gate register

This is the PRD's ten gates, reviewed against official documentation. Every gate requiring implementation/runtime or security evidence remains Pending or conditionally Blocked until a later authorized phase.

| Gate | Documentary result / proposed path | Gate status now | Proof / action needed |
|---|---|---|---|
| FG-01 Independent free hosting / 24/7 | Workers Free static + serverless documented; no home-laptop dependency in topology | **Pending — candidate** | Actual free account configuration, remote off-laptop pilot, measured outages/cold starts; no SLA claim |
| FG-02 Persistent metadata, memory and original files | D1 four-database logical design with 860 MB envelope fits paper limits | **Pending — candidate** | Physical DB overhead, BLOB upload/download, encryption, recovery and real account quota tests |
| FG-03 Free public AI and embeddings | 10k neurons/day documented; Gemma candidate; local browser embedding option | **Pending — candidate** | Free plan model call after authorized setup, token metering, Telugu/English quality and egress tests |
| FG-04 Confidential AI/OCR without always-on laptop | Browser-local option documented; no compliant fully server-side private LLM/OCR verified | **Pending for local path; blocked for remote confidential AI and unsupported device** | Device compatibility, model/license/assets, latency, OCR, outbound-marker and isolation tests; seek owner decision if local path fails |
| FG-05 Password-only secure auth | Firebase Spark password path and app sessions proposed | **Pending — candidate** | Actual plan availability and provider signup restriction; secure token/session/recovery and abuse test; owner residual-risk review |
| FG-06 Document limits | 250 MB original target fits documented 500 MB active DB with headroom | **Pending — candidate** | Maximum count/size/total, physical footprint, staging/CPU, concurrent admission and throughput tests |
| FG-07 Owner priority / free cost controls | Documented free daily caps, D1 failure and AI fail on quota; application controls proposed | **Pending — candidate** | Confirm no paid settings/credits, quotas, actual billing evidence, simulated exhaustion and attack; disclose shared account limit |
| FG-08 Encrypted backup/restore | Client encryption + active/standby restore possible in budget on paper | **Pending — candidate** | Full synthetic backup/restore, wrong-key/tamper/interruption, device memory and no stale grants |
| FG-09 Format generation + Telugu OCR | Documented browser OCR/parser/DOCX methods; PDF and language quality not tested | **Pending — candidate** | TXT/PDF/DOCX open/render; Telugu fonts/shaping, scanned OCR, CPU/RAM/device verification |
| FG-10 Safe real confidential use | Security/retention plan only, app secrets/authorization not proven | **Blocked for real data until review and release evidence** | Adversarial testing, reviewed provider terms/data locality, secure deploy/key custody, zero-cost proof, explicit owner approval |

Private/Restricted data to an external AI service is **permanently prohibited by the current approved PRD**, not merely pending a technical test. Do not choose it as an alternative. No live provider calls, tests, billing checks or resources were created in this architecture review; current official documentation is the evidence for candidates. A complete PASS requires observed evidence. Do not use real identity documents for validation.

## 18. Test and capacity-validation plan (future authorization only)

| Test gate | Synthetic test | Acceptance / linked PRD test |
|---|---|---|
| T-01 | Public visit with owner's laptop off; test static and dynamic paths over observation window | Independent access; report observed failures, AT-20 |
| T-02 | One owner login and non-owner UID, login flood, expired/revoked cookie, provider recovery | Only fixed owner; safe revoke/change/recovery, AT-04/24 |
| T-03 | Upload 100 synthetic originals, sizes up to 10 MB, total 250 MB; oversize and concurrency | No over-allocation, physical sizes/row limits measured, AT-09/10 |
| T-04 | Download 10 MB fixture, tamper ciphertext, alter chunks / manifest | Exact original digest; denial on tamper, p95 initiation tracked, AT-05/06 |
| T-05 | Public answerable/unknown corpus (at least 30 known prompts, 10 unknown/conflicting; bilingual) | Proposed ≥90% correctness, all unknown fixtures abstain, permitted sources, AT-01/02 |
| T-06 | Prompt injection, direct requests, guessed IDs and stale versions | Zero unauthorized results, public binding cannot reach private DB, AT-03/12/13/22 |
| T-07 | Restricted grant scope/expiry/revoke/forward risks; Aadhaar fake fixture denied | Exact eligible resource only, new access denied when invalid, AT-07/08 |
| T-08 | OCR text-native/scanned PDFs, image, DOCX/XLSX/TXT with Telugu and malformed files | Segregated safe parsing, review failure, original preserved when appropriate, AT-09/11 |
| T-09 | Synthetic private marker in original, OCR, query, vectors, memory and generated document; capture network/AI/log sinks | No confidential marker to external AI/telemetry, no permanent visitor transcript, AT-16/17 |
| T-10 | Generate text/PDF/DOCX from allowed facts (Telugu and English) | Open/read correctly; grounded and reviewed; private outputs, AT-14/21 |
| T-11 | Owner conversation persist/retrieve/delete; visitor private isolation | Immediate exclusion and cleanup evidence, AT-15/16 |
| T-12 | Free quota exhaustion, rate flood and concurrent AI reservation; test unknown/paid-only model failure | Pause public, owner priority when possible, fail closed, no spend, AT-19/23 |
| T-13 | Full encrypted export/restore; bad secret, corruption, interruption, old-grant restoration | Current state intact until verified; grants/sessions disabled; AT-18 |
| T-14 | Benchmark Workers auth/D1 chunk reads/writes/crypto, client OCR/ML and device models | Meet CPU/memory caps and record latency p95; proposed thresholds PRD §3.2 |
| T-15 | Configuration/data protection review: no paid settings, actual service quotas, TLS, encryption, logs and key custody | FG-10 security evidence, residual-risk owner review, AT-22/23 |

Test representative mobile and desktop devices with the owner's consent after implementation is separately authorized. Never simulate a production attack or test real ID documents. Tests here are specifications, not executed results.

## 19. Architecture risks, trade-offs and decision points

| Risk | Impact | Mitigation / blocker |
|---|---|---|
| Workers Free 10 ms CPU too restrictive for crypto / D1 BLOB encoding | High | Smaller binary chunks, local computation, short handlers and actual benchmark. If not feasible, architecture blocked rather than switch to automatic billing. |
| D1 is relational storage, not designed as unrestricted object vault | Medium–High | Small fixed capacity, binary chunks, manifest and headroom; verify physical growth, read/write/time travel. No R2 fallback on current strict budget. |
| Browser WebGPU/WASM/device not capable of private LLM or large OCR | High | Small pinned model, bounded jobs and benchmark; original retrieval independent. Feature blocked on unsupported device, no private cloud AI. |
| Public canonical intent reduces free-text nuance | Medium–High | Owner-approved safe topic catalog, multilingual local mapping, evidence and clarification. Test quality; if inadequate require redesign approval. |
| Public request flood exhausts account-level free quota despite app limits | High | Admission, per-client rate limits, public pause, headroom; absolute uptime/reserve not established. |
| Provider model retired/paid-only | High | Recheck pricing/deprecation/model status before enablement; keep feature blocked rather than paid fallback. Official notes show models can move plans or retire [S15, S17]. |
| Cloud provider data region/operator retention differs from desired trust | High | Review terms, location, key custody and backups, no real files until approval; do not claim India-only residency. |
| Password-only and existing session downloads | High | Compensating controls plus residual risk acceptance; no unnoticed second-factor change. |
| Public projection and private store update fail mid-operation | High | Versioned, fail-closed state machine, revoke prior to private mutation, reconcile and prevent stale responses. |
| Generated PDF fonts/shaping or OCR quality poor | Medium | Local library and licensed font benchmark, owner review; do not claim unusable output complete. |
| Backup export/restore exceeds device or slot budgets | High | Chunked transfer, measured streaming and inactive slot; reject safely, owner-approved redesign if blocked. |

**Fallback choices requiring explicit later approval:** adjust capacity/latency targets after measurement; limit supported device classes for local private AI; a separately approved temporary limited scope (public QA + secure owner file retrieval only, with other MVP capabilities marked blocked); or revisit provider/architecture under the unchanged ₹0 and privacy constraints. None is automatically activated. The approved full MVP scope remains the baseline.

## 20. Architecture-to-PRD traceability

| PRD functional group | Architecture location | Primary verification |
|---|---|---|
| FR-001–007 Auth/authorization | §5–7, §14 | T-02, T-04, T-07 |
| FR-008–013 Public chat | §9.2–9.3, §12 | T-05, T-06, T-12 |
| FR-014–019 Private/restricted chat | §7–9 | T-04, T-07, T-09 |
| FR-020–025 RAG | §8–9 | T-05, T-06, T-09 |
| FR-026–033 Vault | §8, §12 | T-03, T-04, T-06 |
| FR-034–038 OCR/extraction | §8.3, §9.5, §10 | T-08, T-09, T-14 |
| FR-039–042 Approval | §9.3 | T-06, T-07 |
| FR-043–047 Generation | §9.4–9.5, §10 | T-09, T-10 |
| FR-048–052 Owner memory | §11 | T-09, T-11 |
| FR-053–056 Dashboard/logs | §5, §11–13 | T-02, T-11, T-12, T-15 |
| FR-057–061 Backup/restore | §8.2, §13 | T-13 |
| FR-062–066 Resources | §12–13 | T-12, T-14, T-15 |
| NFR-001–017 | §3, §5, §8–14, §17–18 | T-01–15 |
| SEC-01–16 | §6–11, §14, §17–18 | T-02–15 |
| PRD FG-01–10 | §17 | Gate-specific evidence required |

## 21. Next document and approval

Architecture review must explicitly approve ADR-01–12 and the candidate constraints. Confirm browser-local confidential computation as the design option, with incompatible-device behavior blocked, residual password-only risk, no usage-based storage subscriptions, and strict gate rules. Do not represent conditional feasibility as a full MVP pass.

After owner approval, **Database Design Document v1.0** will define D1/SQLite schema, separate public/control/vault data stores, versioning, encrypted BLOB chunk/manifests, session/grant hashing, quotas, approval states, index strategies, migrations, deletion and recovery consistency. The **API Design Document** follows database approval. Both design documents must retain feasibility blockers and cannot authorize provisioning or development. Runtime tests and cloud configuration can occur only after explicit separate approval of all design documents and authorized implementation/validation work, using synthetic data. Real Aadhaar/PAN and other sensitive files stay out until FG-10 passes and the owner explicitly authorizes use.

| Stage | Status |
|---|---|
| Requirements baseline | Approved |
| PRD v1.0 | Explicitly approved |
| Documentary feasibility review | Completed; provider documentation only |
| System Design Architecture v1.0 | Prepared; approval pending |
| Database Design | Not started |
| API Design | Not started |
| Provisioning, development and live validation | Not started / not authorized |
| Real confidential production data / release | Not authorized, FG-10 blocked |

## 22. Official source register

Sources reviewed 31 December 2026. These are provider/project documentation and change notices, not actual account configuration or test evidence. Free limits and model availability can change; recheck before every authorization gate. Pricing listed in the architecture is a planning constraint only; no paid service is authorized.

| ID | Source | Relevant evidence |
|---|---|---|
| S01 | [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/) | Requests, free CPU/memory, subrequests and static asset limits |
| S02 | [Cloudflare Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) | Workers Free vs Paid and usage model |
| S03 | [Static assets billing and limitations](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) | Static asset traffic, Worker invocation and free-tier errors |
| S04 | [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) | 5M daily reads, 100k writes, 5 GB total and behavior at free limits |
| S05 | [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) | 500 MB Free DB, 10 DBs, row/BLOB size, bound/query limits |
| S06 | [R2 getting started](https://developers.cloudflare.com/r2/get-started/) and [Workers pricing — R2](https://developers.cloudflare.com/workers/platform/pricing/#r2) | R2 subscription/checkout and usage billing |
| S07 | [Supabase pricing](https://supabase.com/pricing) and [Project pausing](https://supabase.com/docs/guides/platform/free-project-pausing) | Free DB/storage/egress and inactivity pause |
| S08 | [Firebase pricing plans](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans) | Spark no-cost plan/no payment information for supported features |
| S09 | [Firebase Authentication limits](https://firebase.google.com/docs/auth/limits) | Instrumentless usage limits, account/email limits |
| S10 | [Firebase password authentication](https://firebase.google.com/docs/auth/web/password-auth) | Password sign-in, password policy and enumeration protection |
| S11 | [Firebase Auth REST API](https://firebase.google.com/docs/reference/rest/auth/) | Password sign-in and change/recovery operations |
| S12 | [Firebase ID token verification](https://firebase.google.com/docs/auth/admin/verify-id-tokens) | Identity and token validation |
| S13 | [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) | Free neurons, reset, model rates and paid restrictions |
| S14 | [Workers AI errors](https://developers.cloudflare.com/workers-ai/platform/errors/) | Quota, out-of-capacity and paid-only failure codes |
| S15 | [Workers AI free-model change notice](https://developers.cloudflare.com/changelog/post/2026-07-28-models-require-workers-paid/) | Free/paid model restrictions, Gemma candidate listed free |
| S16 | [Gemma 4 model card](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/) and [Gemma 4 announcement](https://developers.cloudflare.com/changelog/post/2026-04-04-gemma-4-26b-a4b-workers-ai/) | Model identity, multilingual capability claim, token unit rates |
| S17 | [Workers AI November model deprecations](https://developers.cloudflare.com/changelog/post/2026-11-05-planned-model-deprecations/) | Model availability changes; Qwen3 30B A3B FP8 listed deprecated, so not proposed |
| S18 | [Transformers.js](https://huggingface.co/docs/transformers.js/main/en/index) | In-browser inference, embeddings, WASM and WebGPU |
| S19 | [WebLLM project](https://github.com/mlc-ai/web-llm) and [getting started](https://github.com/mlc-ai/web-llm/blob/main/docs/user/get_started.rst) | Device-local browser inference and WebGPU prerequisite |
| S20 | [Tesseract.js FAQ](https://github.com/naptha/tesseract.js/blob/master/docs/faq.md) | Browser OCR and need for PDF rasterization |
| S21 | [PDF.js](https://mozilla.github.io/pdf.js/) | PDF parsing and rendering in web environment |
| S22 | [Tesseract language models](https://github.com/tesseract-ocr/tessdata_fast) and [Telugu script model](https://github.com/tesseract-ocr/tessdata/blob/main/script/Telugu.traineddata) | OCR language assets; accuracy not established |
| S23 | [Mammoth documentation](https://github.com/mwilliamson/mammoth.js/blob/master/README.md) | Local DOCX raw-text extraction; external file access considerations |
| S24 | [SheetJS CE import tutorial](https://docs.sheetjs.com/docs/getting-started/examples/import/) | Browser XLSX parsing |
| S25 | [docx Packer browser output](https://docx.js.org/api/classes/index.Packer.html) | Browser-compatible Blob generation |
| S26 | [Workers AI data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/) | No training, stateless retention commitment and limited exceptions; gateway/stateful retention |
| S27 | [D1 data security](https://developers.cloudflare.com/d1/reference/data-security/) | Encryption at rest and TLS |
| S28 | [D1 Time Travel and backups](https://developers.cloudflare.com/d1/reference/time-travel/) | Seven-day free recovery window; historical data concern |
| S29 | [D1 data location](https://developers.cloudflare.com/d1/configuration/data-location/) | Database locality and execution distinction |
| S30 | [Worker service bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/) | Internal service calls and non-public Worker topology |
| S31 | [D1 read replication](https://developers.cloudflare.com/d1/best-practices/read-replication/) | Primary/fresh reads and session consistency |
| S32 | [D1 Workers Binding API](https://developers.cloudflare.com/d1/worker-api/) | ArrayBuffer/BLOB conversion |
| S33 | [D1 Database API](https://developers.cloudflare.com/d1/worker-api/d1-database/) | Prepared statements/batches and transaction limitations |
| S34 | [Workers Web Crypto](https://developers.cloudflare.com/workers/runtime-apis/web-crypto/) | AES-GCM and key primitives support |
| S35 | [Worker environment variables and secrets](https://developers.cloudflare.com/workers/configuration/environment-variables/) | Secret handling |
| S36 | [Worker rate-limit bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) | Approximate per-location limiting; not global accounting |
| S37 | [Workers.dev routes](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/) | Personal/hobby subdomains; production-domain caveat |
| S38 | [Identity Platform project configuration](https://docs.cloud.google.com/identity-platform/docs/reference/rest/v2/Config) | Project-level disabling of end-user signups, eligibility pending |
| S39 | [Firebase session management](https://firebase.google.com/docs/auth/admin/manage-sessions) | Provider token lifecycle and revocation, separate from app sessions |

---

**Architecture approval:** Pending.  
**Provider-specific plan and security validation:** Pending.  
**Development, paid services, deployment and real identity-document uploads:** Not authorized.

**End of document.**
