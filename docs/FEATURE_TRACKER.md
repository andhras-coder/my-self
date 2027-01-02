# MySelf AI feature tracker

**1 January 2027** · **29/66 accepted** · M-04 in local review

## Module approval workflow

The owner approves development by module. Track acceptance separately for each requirement. Record dependencies and manual verification before review. New unit and integration tests are deferred at the owner's request. Deployment and subsequent modules require separate approval.

## M-01 development record

FR-003 through FR-007 cover owner authorization, scoped grants, immediate withdrawal, owner-only downloads and credential changes. Use local synthetic resources until M-05 provides vault storage. Restricted Q&A depends on M-03 and M-04. Verify isolation, expiry, credential handling and cost limits before release. FG-05, FG-07 and FG-10 remain open.

- **Design** — Retrieved 30 Stitch screens. Active owner sessions authorize sensitive downloads without a second password. New passwords must contain at least 15 characters.
- **Local scope** — Run npm run dev:owner. The owner app uses localhost:5173. The separate restricted app uses 127.0.0.1:5174. Synthetic originals and knowledge, grants and sessions use in-memory development storage. Links work on this computer only and stop working after a server restart.
- **API decisions** — Local grants use one-time fragment links, versioned permissions, 30-minute visitor sessions and a seven-day maximum link lifetime. The local revoke endpoint completes synchronously with 204. The future operation API specifies 202. Only standalone knowledge and single-chunk sample files are currently supported.
- **Review pending** — End-to-end sharing, revocation and downloads with the real vault, live Firebase password changes, administrator recovery approval and production isolation. Password updates affect the real Firebase account. No automated tests added or run in this module pass.
- **Local settings** — RESTRICTED_ORIGIN, RESTRICTED_SESSION_HMAC_SECRET, RESTRICTED_CSRF_SECRET, SHARE_TOKEN_HMAC_SECRET and GRANT_LABEL_KEY. Use independent random secret values.

## M-12 development record

FR-062 through FR-066 cover usage visibility, public admission, owner priority, zero-cost safeguards and workload limits. Use the M-01 local catalog and separate public database. FG-03, FG-06 and FG-07 need real provider and capacity evidence before release. Check local builds and screens manually. Defer new unit and integration tests.

### Local review of M-12

- Run `npm run dev:owner` and open Resources in the owner workspace. The public availability page is at `http://127.0.0.2:5175`. Keep `PUBLIC_RATE_LIMIT_HMAC_SECRET` in the ignored local environment file.
- The local public ledger is isolated and in memory. It starts paused. An owner can manually pause, but resume requires verified model readiness, free capacity and a current trusted observation. There is no provider adapter or paid fallback. Restarting the server clears local counters, workloads and manual changes.
- Provisional app limits are 500 public status requests per UTC day, 10 per client per rolling minute, 4 concurrent status requests and 2 simultaneous AI reservations per budget. Public AI pauses at 90% of its app allowance. Owner priority is best effort. These limits do not verify provider billing or protect against upstream account exhaustion.
- The workload monitor records preparation of owner download responses, with a 262,144-byte single-chunk limit, two concurrent preparations and a 10-second deadline. It retains safe metadata for up to 30 days with cleanup on access. No document content is staged. OCR, AI and vault upload integrations await their respective modules.
- Reviewed the desktop and mobile dashboard layout using synthetic data, the mobile public page and local usage output. Verified the paused public response. Live quota, free-plan, provider, workload and authenticated end-to-end checks remain pending. Automated unit and integration tests deferred.

## M-05 local review

Browser review with isolated synthetic data covered desktop and mobile layouts, a two-chunk upload, text preview, verified owner and restricted downloads, metadata edits, replacement, denied visitor access after replacement and deletion. Reopening the local database recovered both chunks. Live Firebase and full capacity checks remain pending. Stitch supplied the 20 screen titles and dimensions without downloadable previews, so visual comparison remains pending.

Open Document Vault after restarting the owner server. Use fictional originals only. Local encrypted files persist under the ignored `.local-vault/` directory. Keep the original vault key and owner UID. Sessions, grants and pending uploads are temporary. Only knowledge examples are seeded.

Check uploads, search, private identity locking, restricted downloads, replacement, revocation and deletion. Validate storage across restarts. Image and text previews are local. Document formats receive basic signature checks only. The local SQLite adapter does not establish D1 feasibility, production isolation, safe file parsing, backup or recovery. These gates remain open.

## M-06 local review

The 26 exported Stitch designs inform the dashboard, selection drawer, progress, results, history, queue and vault integration. Restart the local server, then select Document Processing. Use fictional originals for review. The browser runs PDF.js, English and Telugu Tesseract OCR and Office XML extraction locally. Results and source references are encrypted separately from originals. Replacement and deletion withdraw those results. Review confirms extraction quality only and does not change sharing permissions.

Local limits are one active attempt, ten minutes per attempt, 80 PDF pages, 40 sheets and 10 MB per extraction within the 40 MB derived budget. OCR confidence below 90% prompts review. No automated test files added. Production parser hardening, device limits, full document coverage and live deployment remain unverified.

## M-07 accepted

The owner can add private facts or select excerpts from completed extractions. OCR review must be completed first. Restricted items require a separate grant. Publication requires confirmation of the exact version and projects only the reviewed title and excerpt into the local public database with an opaque version ID. The preview is illustrative. Public AI and production deployment remain separate.

The 30 exported Stitch screen pairs guided desktop and mobile implementation. Review with synthetic records. Verify protected identity handling, sensitive text detection, stale approvals, restricted grants and withdrawal. Pattern matching cannot identify every sensitive detail. The local adapter rebuilds active projections from encrypted versions on startup. Use up to 500 items and 25 excerpts per approval. No automated test files added.

## M-04 local review

Phase 3 owner indexing and retrieval are in local review. Bulk indexing skips verified current records. Reindex forces a rebuild. Edits reuse unchanged passages within the same entry and classification. Replacements and permission changes invalidate affected indexes. Verify Index Consistency checks encrypted vectors and current references. Public and restricted chat remain separate work.

Use Save document privately on a completed extraction to consolidate text by page and preserve table rows. Knowledge Base → Manage Index → View Details → View Chunks shows coverage, repeated headings and overlap. Reindex older entries to use the updated chunking strategy. The owner build and local server use EMBEDDING_MODEL and EMBEDDING_DIMENSIONS from the ignored .env file.

Use npm run prepare:model once before starting the local owner app. In Knowledge Base, select eligible items, index and search. The local multilingual E5 small model uses 384 dimensions. Hybrid retrieval combines BM25 and cosine ranks with reciprocal rank fusion. Verify excerpts against the original source. Similarity thresholds are provisional. FR-022 and FR-023 remain partial until public and restricted chat enforce scope and generate grounded answers. Production storage and deployment remain unverified.

## Before development

- [x] Scaffold created. The [API design](MySelf_AI_API_Design_v1.0.md) records approval of the [PRD](MySelf_AI_PRD_v1.0.md), [architecture](MySelf_AI_System_Design_Architecture_v1.0.md) and [database design](MySelf_AI_Database_Design_v1.0.md).
- [ ] Resolve the missing companion `MySelf_AI_OpenAPI_v1.0.yaml` and record API design approval.
- [ ] Check [PRD section 15.2](MySelf_AI_PRD_v1.0.md) before each feature. Record applicable gate evidence and any separately approved scope changes. Preserve the ₹0 constraint.
- [x] Record explicit approval for the first feature.

## Feature queue

Grouped by PRD section 7 for lookup. Row order does not imply approval or dependency order. The PRD defines each row’s full acceptance criteria.

### M-01 Authentication and authorization

| ID | Feature | Status | Start approval | Owner acceptance |
|---|---|---|---|---|
| FR-001 | Single-owner password authentication | Accepted | 2027-01-01 | 2027-01-01 |
| FR-002 | Secure session lifecycle | Accepted | 2027-01-01 | 2027-01-01 |
| FR-003 | Server-enforced role and resource checks | Accepted | 2027-01-01 | 2027-01-01 |
| FR-004 | Expiring, scoped sharing links | Accepted | 2027-01-01 | 2027-01-01 |
| FR-005 | Revoke shared access | Accepted | 2027-01-01 | 2027-01-01 |
| FR-006 | Owner-only sensitive download | Accepted | 2027-01-01 | 2027-01-01 |
| FR-007 | Secure credential lifecycle | Accepted | 2027-01-01 | 2027-01-01 |

### M-02 Public AI chat

Local review uses the 31 exported Stitch screens and the isolated public projection. Profile matching runs in the browser. The owner enabled general chat on 2027-01-02. General and unmatched questions send the current message and language to OpenRouter without conversation history. With PUBLIC_FREE_MODEL=openrouter/free the server can select sentences from approved public excerpts via OpenRouter. Paid models stay disabled. Source text stays in its published language. Manual checks used synthetic public facts. Live provider selection, owner acceptance and production publication sync remain pending.

| ID | Feature | Status | Start approval | Owner acceptance |
|---|---|---|---|---|
| FR-008 | Anonymous question access | In review | 2027-01-02 | — |
| FR-009 | Public-only grounding | In review | 2027-01-02 | — |
| FR-010 | Evidence and uncertainty | In review | 2027-01-02 | — |
| FR-011 | Public access limits | In review | 2027-01-02 | — |
| FR-012 | Ephemeral public conversations | In review | 2027-01-02 | — |
| FR-013 | Quota-aware interaction | In review | 2027-01-02 | — |

### M-03 Private and restricted chat

| ID | Feature | Status | Start approval | Owner acceptance |
|---|---|---|---|---|
| FR-014 | Private owner assistant | Pending | — | — |
| FR-015 | Original-document intent | Pending | — | — |
| FR-016 | Missing or unavailable files | Pending | — | — |
| FR-017 | Restricted assistant/view | Pending | — | — |
| FR-018 | Bilingual interaction | Pending | — | — |
| FR-019 | Privacy-safe intent routing | Pending | — | — |

### M-04 RAG knowledge base

| ID | Feature | Status | Start approval | Owner acceptance |
|---|---|---|---|---|
| FR-020 | Manual ingestion | Pending | — | — |
| FR-021 | Process eligible knowledge | In review | 2027-01-01 | — |
| FR-022 | Permission-constrained retrieval | In review | 2027-01-01 | — |
| FR-023 | Grounded response generation | In review | 2027-01-01 | — |
| FR-024 | Index consistency | In review | 2027-01-01 | — |
| FR-025 | Safe processing boundaries | In review | 2027-01-01 | — |

### M-05 Secure document vault

| ID | Feature | Status | Start approval | Owner acceptance |
|---|---|---|---|---|
| FR-026 | Upload originals | Accepted | 2027-01-01 | 2027-01-01 |
| FR-027 | Enforce capacity limits | Accepted | 2027-01-01 | 2027-01-01 |
| FR-028 | Metadata and search | Accepted | 2027-01-01 | 2027-01-01 |
| FR-029 | Update and replace | Accepted | 2027-01-01 | 2027-01-01 |
| FR-030 | Download original files | Accepted | 2027-01-01 | 2027-01-01 |
| FR-031 | Delete and deauthorize | Accepted | 2027-01-01 | 2027-01-01 |
| FR-032 | Private identity documents | Accepted | 2027-01-01 | 2027-01-01 |
| FR-033 | Data integrity | Accepted | 2027-01-01 | 2027-01-01 |

### M-06 OCR and document processing

| ID | Feature | Status | Start approval | Owner acceptance |
|---|---|---|---|---|
| FR-034 | Extract supported readable content | Accepted | 2027-01-01 | 2027-01-01 |
| FR-035 | Scanned-document OCR | Accepted | 2027-01-01 | 2027-01-01 |
| FR-036 | Handle unsafe or unsupported input | Accepted | 2027-01-01 | 2027-01-01 |
| FR-037 | Preserve original independently | Accepted | 2027-01-01 | 2027-01-01 |
| FR-038 | Review processing status | Accepted | 2027-01-01 | 2027-01-01 |

### M-07 Knowledge approval system

| ID | Feature | Status | Start approval | Owner acceptance |
|---|---|---|---|---|
| FR-039 | Private-by-default ingestion | Accepted | 2027-01-01 | 2027-01-01 |
| FR-040 | Review and publish selected knowledge | Accepted | 2027-01-01 | 2027-01-01 |
| FR-041 | Withdraw or reclassify | Accepted | 2027-01-01 | 2027-01-01 |
| FR-042 | Sensitive-publication safeguard | Accepted | 2027-01-01 | 2027-01-01 |

### M-08 Document generation

| ID | Feature | Status | Start approval | Owner acceptance |
|---|---|---|---|---|
| FR-043 | Generate supported documents | Pending | — | — |
| FR-044 | Clarify uncertain content | Pending | — | — |
| FR-045 | Review and export | Pending | — | — |
| FR-046 | Protect generation inputs/outputs | Pending | — | — |
| FR-047 | Distinguish originals and generated files | Pending | — | — |

### M-09 Conversation memory

| ID | Feature | Status | Start approval | Owner acceptance |
|---|---|---|---|---|
| FR-048 | Store owner conversations | Pending | — | — |
| FR-049 | Retrieve authorized previous context | Pending | — | — |
| FR-050 | Delete conversations and derived memory | Pending | — | — |
| FR-051 | Limit visitor memory | Pending | — | — |
| FR-052 | Memory privacy | Pending | — | — |

### M-10 Owner dashboard

| ID | Feature | Status | Start approval | Owner acceptance |
|---|---|---|---|---|
| FR-053 | Central administration | Pending | — | — |
| FR-054 | Safe event logging | Pending | — | — |
| FR-055 | Owner access log review | Pending | — | — |
| FR-056 | State and confirmation feedback | Pending | — | — |

### M-11 Backup and recovery

| ID | Feature | Status | Start approval | Owner acceptance |
|---|---|---|---|---|
| FR-057 | Encrypted backup export | Pending | — | — |
| FR-058 | Manual restore | Pending | — | — |
| FR-059 | Recovery safety | Pending | — | — |
| FR-060 | Restore permission consistency | Pending | — | — |
| FR-061 | Recovery transparency | Pending | — | — |

### M-12 Resource management

| ID | Feature | Status | Start approval | Owner acceptance |
|---|---|---|---|---|
| FR-062 | Free resource status | Accepted | 2027-01-01 | 2027-01-01 |
| FR-063 | Public abuse limits and owner priority | Accepted | 2027-01-01 | 2027-01-01 |
| FR-064 | Fail closed on quota exhaustion | Accepted | 2027-01-01 | 2027-01-01 |
| FR-065 | No paid provisioning | Accepted | 2027-01-01 | 2027-01-01 |
| FR-066 | Safe workload handling | Accepted | 2027-01-01 | 2027-01-01 |

## Feasibility gates

See PRD section 13 for evidence requirements. Pending means no passing evidence has been recorded here.

| Gate | Question | Status | Evidence |
|---|---|---|---|
| FG-01 | Is independent free hosting with a public URL viable? | Pending | — |
| FG-02 | Can persistent metadata, owner memory and original files fit? | Pending | — |
| FG-03 | Can non-confidential AI inference and embeddings run free? | Pending | — |
| FG-04 | Can confidential OCR, embeddings, knowledge answering and generation stay within a trusted environment without an always-on laptop, at ₹0? | Pending | — |
| FG-05 | Can the owner use password-only authentication securely within approved constraints? | Pending | — |
| FG-06 | Are 100 originals / 10 MB per file / 250 MB total attainable? | Pending | — |
| FG-07 | Can owner prioritization and safe cost controls be enforced? | Pending | — |
| FG-08 | Can encrypted backup and restore operate within free resources? | Pending | — |
| FG-09 | Do text/PDF/DOCX generation and Telugu OCR/rendering fit verified capacity? | Pending | — |
| FG-10 | Is production use of real confidential documents safe enough? | Pending | — |

## FR-001 work record

- **Scope** — Owner login only via POST /api/v1/owner/auth/login. No registration, logout, renewal, recovery or other features.
- **Contract** — API design sections 4 and 13.2 describe LoginRequest and OwnerSession. The normative YAML is missing and API approval remains open.
- **Checks** — Valid synthetic owner receives a session. Wrong passwords and other identities receive the same generic error. Reject cross-origin requests and user-selected UIDs. Check cookie flags, absence of credentials in logs and responses, and absence of registration routes.
- **Gates** — FG-05 requires verification of Firebase Spark signup restrictions, fixed UID, recovery and session security. Check free usage and abuse limits under FG-07. FG-10 blocks real confidential data.
- **Configuration** — OWNER_ORIGIN, FIREBASE_PROJECT_ID, FIREBASE_API_KEY, OWNER_FIREBASE_UID, OWNER_SESSION_HMAC_SECRET, OWNER_CSRF_SECRET. Keep values out of Git.
- **Evidence** — Six synthetic tests pass using Node SQLite and mocked authentication (npm run test:owner). Worker type checks pass (npm run check:owner). Provisional login fields are email and password. Stitch desktop export integrated. Mobile layout and feedback states adapted from the responsive export. Chromium tests passed with mocked login responses. Run npm run dev:owner for local Firebase sign-in on localhost with an in-memory database. Live Firebase authentication, signup restrictions, D1 provisioning, owner account setup and end-to-end verification remain open.

## Feature work record

Copy this block for each proposed feature and retain previous records.

- **FR ID and scope** —
- **Dependencies and applicable gates** —
- **Acceptance criteria and planned checks** —
- **Environment variable names needed** —
- **Test results, evidence and blockers** —

## FR-002 work record

- **Scope** — Restore a valid owner session on refresh, enforce idle and absolute expiry, sign out here or everywhere. No password changes or dashboard features.
- **Dependencies** — FR-001, CONTROL_DB, existing session and CSRF secrets. FG-05 and FG-07 remain open for production. Test locally with synthetic sessions.
- **Checks** — Verify cookie replay rejection, cross-origin and CSRF rejection, expiry boundaries, revocation across devices and responsive UI. No credential storage in browser scripts or external assets.

- **Design** — Retrieved all 12 desktop and mobile FR-002 designs from Stitch. Used the generic Owner label and omitted unsupported encryption claims.
- **API addition** — POST /api/v1/owner/auth/session/activity records interaction or an explicit request to stay signed in. Requires session cookie, same origin and CSRF token. Status reads never extend the idle timeout.
- **Evidence** — 12 synthetic integration tests across FR-001 and FR-002, including an in-flight login during global revocation. Browser checks use the Worker with synthetic authentication and SQLite. Owner accepted after manual review. Local sessions survive browser refresh and end on server restart. No production deployment.

## Decision log

| Date | Feature | Owner decision or instruction | Scope |
|---|---|---|---|
| 2026-12-31 | All | Hold development | Explicit approval required for each feature |
| 2027-01-01 | FR-001 | Start requested | Owner login only, prerequisites pending |
| 2027-01-01 | FR-001 | Accepted after manual testing | Owner login, commit `da49fdb` |
| 2027-01-01 | FR-002 | Start approved | Secure session lifecycle |
| 2027-01-01 | FR-002 | Accepted | Commit 1b2a3d2 |
| 2027-01-01 | M-01 | Module development approved | FR-003 through FR-007 |
| 2027-01-01 | M-01 | Accepted after manual review | Local implementation f8094de. Vault and live-provider verification remain open. |
| 2027-01-01 | M-12 | Development approved | FR-062 through FR-066 |
| 2027-01-01 | M-12 | Accepted after manual review | Local implementation 2b78427 |
| 2027-01-01 | M-05 | Local review | FR-026 through FR-033, owner acceptance pending |
| 2027-01-01 | M-05 | Accepted after manual review | Local implementation 77e9cd8 |
| 2027-01-01 | M-06 | Development approved | FR-034 through FR-038, owner acceptance pending |
| 2027-01-01 | M-06 | Accepted after manual review | Local implementation 08b0347 |
| 2027-01-01 | M-07 | Development approved | FR-039 through FR-042 |
| 2027-01-01 | M-07 | Accepted | 71b3b56 |
| 2027-01-01 | M-04 | Development approved | FR-021 through FR-025 |
| 2027-01-01 | M-06 | Phase 1 accepted |
| 2027-01-02 | M-04 | Phase 2 accepted | Text preprocessing and chunking |
| 2027-01-02 | M-04 | Phase 3 in local review | Incremental indexing, retrieval and consistency checks | Document loading, extraction and scanned table review. Known limits include OCR errors, raw PDF safety checks and the 80-page cap. |

## Environment configuration

The root `.env` holds local configuration. Keep it private. The matching `.env.example` lists proposed variable names with blank credential fields. Update both when an approved feature needs another setting. Record names only in this tracker.

Only expose explicitly public settings to browser builds. Limit each Worker to the secrets and bindings it needs. Keep deployment credentials out of application runtime. Use Worker secrets for deployed sensitive values and D1 bindings for databases. Owner passwords and backup recovery secrets remain owner-controlled.

The Worker expects runtime bindings. Keep the local Firebase configuration private.
