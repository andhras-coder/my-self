# MySelf AI

This npm workspace contains the project structure only. There are no dependencies, entry points, build scripts, migrations or deployed resources.

| Directory | Intended responsibility |
| --- | --- |
| `apps/{public,owner,restricted}` | Separate React and TypeScript browser apps, each paired with its own same-origin API |
| `workers/{public,owner,restricted}` | Separate Cloudflare Workers for the three API surfaces under `/api/v1` |
| `packages/contracts` | Wire types grouped by audience |
| `packages/browser-local` | Confidential processing on authorized devices, with generation reserved for the owner |
| `database/migrations` | Separate histories for CONTROL_DB and PUBLIC_DB, plus one vault history shared by VAULT_A and VAULT_B |
| `tests` | Contract, integration, end-to-end, security and capacity checks using synthetic fixtures |

The public Worker may access only PUBLIC_DB and approved public AI. Restricted access must stay within the redeemed grant. These directories document intended boundaries. Enforcement and verification remain future work.

## Design references

- [Product requirements](docs/MySelf_AI_PRD_v1.0.md)
- [System architecture](docs/MySelf_AI_System_Design_Architecture_v1.0.md)
- [Database design](docs/MySelf_AI_Database_Design_v1.0.md)
- [API design](docs/MySelf_AI_API_Design_v1.0.md)

The API design references `MySelf_AI_OpenAPI_v1.0.yaml`. That companion file was absent from the supplied documents. Contract directories remain empty.
