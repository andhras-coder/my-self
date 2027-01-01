# MySelf AI feature tracker

**1 January 2027** · **1/66 accepted** · FR-002 in review

The owner accepted **FR-001, single-owner password authentication**. Its scope covers valid and invalid login and prevention of additional owner registration. Session lifecycle is tracked separately under FR-002.

## How to approve one feature

1. Select one FR ID. Before coding, record its scope, dependencies, applicable feasibility gates and planned acceptance, privacy, security and cost checks in the work record below. Resolve prerequisites or mark it blocked.
2. Wait for explicit owner approval, for example “Approve development of FR-001 only.” Record the date and decision. Only one feature may be approved or underway at a time.
3. Move that row from Pending to Approved, then In progress. Use synthetic data. Pause for approval if the scope changes or another feature is needed.
4. Record test results and evidence, then mark the row In review. The owner can request changes or accept that feature. Only acceptance counts toward progress.
5. Update the totals and decision log. Stop until the owner explicitly approves another ID. Acceptance does not authorize deployment.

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
| FR-002 | Secure session lifecycle | In review | 2027-01-01 | — |
| FR-003 | Server-enforced role and resource checks | Pending | — | — |
| FR-004 | Expiring, scoped sharing links | Pending | — | — |
| FR-005 | Revoke shared access | Pending | — | — |
| FR-006 | Owner-only sensitive download | Pending | — | — |
| FR-007 | Secure credential lifecycle | Pending | — | — |

### M-02 Public AI chat

| ID | Feature | Status | Start approval | Owner acceptance |
|---|---|---|---|---|
| FR-008 | Anonymous question access | Pending | — | — |
| FR-009 | Public-only grounding | Pending | — | — |
| FR-010 | Evidence and uncertainty | Pending | — | — |
| FR-011 | Public access limits | Pending | — | — |
| FR-012 | Ephemeral public conversations | Pending | — | — |
| FR-013 | Quota-aware interaction | Pending | — | — |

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
| FR-021 | Process eligible knowledge | Pending | — | — |
| FR-022 | Permission-constrained retrieval | Pending | — | — |
| FR-023 | Grounded response generation | Pending | — | — |
| FR-024 | Index consistency | Pending | — | — |
| FR-025 | Safe processing boundaries | Pending | — | — |

### M-05 Secure document vault

| ID | Feature | Status | Start approval | Owner acceptance |
|---|---|---|---|---|
| FR-026 | Upload originals | Pending | — | — |
| FR-027 | Enforce capacity limits | Pending | — | — |
| FR-028 | Metadata and search | Pending | — | — |
| FR-029 | Update and replace | Pending | — | — |
| FR-030 | Download original files | Pending | — | — |
| FR-031 | Delete and deauthorize | Pending | — | — |
| FR-032 | Private identity documents | Pending | — | — |
| FR-033 | Data integrity | Pending | — | — |

### M-06 OCR and document processing

| ID | Feature | Status | Start approval | Owner acceptance |
|---|---|---|---|---|
| FR-034 | Extract supported readable content | Pending | — | — |
| FR-035 | Scanned-document OCR | Pending | — | — |
| FR-036 | Handle unsafe or unsupported input | Pending | — | — |
| FR-037 | Preserve original independently | Pending | — | — |
| FR-038 | Review processing status | Pending | — | — |

### M-07 Knowledge approval system

| ID | Feature | Status | Start approval | Owner acceptance |
|---|---|---|---|---|
| FR-039 | Private-by-default ingestion | Pending | — | — |
| FR-040 | Review and publish selected knowledge | Pending | — | — |
| FR-041 | Withdraw or reclassify | Pending | — | — |
| FR-042 | Sensitive-publication safeguard | Pending | — | — |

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
| FR-062 | Free resource status | Pending | — | — |
| FR-063 | Public abuse limits and owner priority | Pending | — | — |
| FR-064 | Fail closed on quota exhaustion | Pending | — | — |
| FR-065 | No paid provisioning | Pending | — | — |
| FR-066 | Safe workload handling | Pending | — | — |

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
- **Evidence** — 12 synthetic integration tests across FR-001 and FR-002, including an in-flight login during global revocation. Browser checks use the Worker with synthetic authentication and SQLite. Manual owner acceptance pending. Local sessions survive browser refresh and end on server restart. No production deployment.

## Decision log

| Date | Feature | Owner decision or instruction | Scope |
|---|---|---|---|
| 2026-12-31 | All | Hold development | Explicit approval required for each feature |
| 2027-01-01 | FR-001 | Start requested | Owner login only, prerequisites pending |
| 2027-01-01 | FR-001 | Accepted after manual testing | Owner login, commit `da49fdb` |
| 2027-01-01 | FR-002 | Start approved | Secure session lifecycle |

## Environment configuration

The root `.env` holds local configuration. Keep it private. The matching `.env.example` lists proposed variable names with blank credential fields. Update both when an approved feature needs another setting. Record names only in this tracker.

Only expose explicitly public settings to browser builds. Limit each Worker to the secrets and bindings it needs. Keep deployment credentials out of application runtime. Use Worker secrets for deployed sensitive values and D1 bindings for databases. Owner passwords and backup recovery secrets remain owner-controlled.

The Worker expects runtime bindings. Keep the local Firebase configuration private.
