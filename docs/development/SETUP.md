# Developer setup

## Prerequisites

- **Node 22 LTS** (see `.nvmrc` → `nvm use`).
- **pnpm 9** via Corepack: `corepack enable`.
- **Docker** (optional, for the containerized dev environment).

## Install

```bash
corepack enable
pnpm install
```

## Environment

```bash
cp .env.example .env.local
```

No secrets are required for the foundation. Variables are validated at boot by `@platform/config`
(`loadEnv()`); invalid config fails fast with a clear message.

## Run the full platform (Phase 8 / Phase 8.1)

The Runtime API requires real infrastructure (Postgres, Redis, Kafka/Redpanda) and a real JWKS
issuer (Ory Hydra) — there is no auth bypass (D-048c: "no fake identity provider"). There are two
alternative ways to run it; **do not combine them** (both bind the same host ports, 3080/3081/3082).

### Flow A — local processes (recommended for day-to-day development, hot reload)

```bash
# 1. Infra only (Postgres/Redis/Redpanda/Keto/Hydra/Temporal/...), no containerized runtime
pnpm dev:up:infra

# 2. One-time (or after a schema change): apply migrations and load demo data
pnpm --filter @platform/db db:migrate:deploy
pnpm dev:seed

# 3. Storefront (Next.js, watch mode) + Runtime API + Worker + Scheduler, all local `tsx watch`
#    processes on :3000/:3080/:3081/:3082 (Phase 8.1 — apps/runtime/scripts/dev-all.mjs)
pnpm dev
```

### Flow B — fully containerized (closest to production; no hot reload)

```bash
pnpm dev:up                                          # infra + runtime-api/worker/scheduler containers
pnpm --filter @platform/db db:migrate:deploy
pnpm dev:seed
```

Storefront still needs its own `pnpm --filter storefront dev` (or `docker compose ... up web`) in
this flow since the containerized runtime doesn't include it. `pnpm dev:down` / `pnpm dev:down:infra`
tear down whichever flow you used.

Open in a browser:

- **Storefront** — <http://localhost:3000>
- **Admin UI** (frozen prototype, served statically — see `apps/admin/prototype/`) — <http://localhost:3080/admin>
- **Runtime API docs / OpenAPI** — <http://localhost:3080/docs> and <http://localhost:3080/openapi.json>
- **Health** — <http://localhost:3080/healthz>, <http://localhost:3080/readyz>, <http://localhost:3080/metrics>
  (api); Worker/Scheduler expose the same three at `:3081` / `:3082` (Phase 8.1's local `pnpm dev` flow,
  or the containerized flow's `runtime-worker`/`runtime-scheduler` host-port mapping).

Every `/api/v1/*` route requires a bearer JWT (real, signed by the local Hydra instance — never
faked). Mint one for local testing:

```bash
pnpm dev:token   # mints + prints a client_credentials JWT from the local Hydra instance
```

```bash
curl -H "Authorization: Bearer $(pnpm -s dev:token)" \
     -H "x-tenant-id: tenant-local" \
     http://localhost:3080/api/v1/products
```

Authorization (Keto) is permissive by default in `APP_ENV=local` (any authenticated principal is
allowed); everywhere else it fails closed and Keto must be reachable. See
`apps/runtime/src/composition.ts` and `.env.example` (`KETO_READ_URL`).

### Docker (infra + runtime only, no watch mode)

```bash
docker compose -f infrastructure/docker/docker-compose.yml \
               -f infrastructure/docker/docker-compose.runtime.yml \
               up -d --build
```

The base file alone (`docker-compose.yml`) starts infra + the storefront container only — the
Runtime API is **not** included unless you add the `docker-compose.runtime.yml` overlay (`pnpm dev:up`
does this for you).

## Common scripts (root)

| Script                                      | Purpose                                                                                                                   |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`                                  | Run apps in watch mode (turbo) — Storefront (`:3000`) + Runtime API/Worker/Scheduler (`:3080`/`:3081`/`:3082`, Phase 8.1) |
| `pnpm dev:up` / `pnpm dev:down`             | Bring the full infra + containerized runtime stack up/down                                                                |
| `pnpm dev:up:infra` / `pnpm dev:down:infra` | Bring only the infra stack up/down (pairs with `pnpm dev`)                                                                |
| `pnpm dev:seed`                             | Load demo tenant/catalog/customer/pricing/inventory data                                                                  |
| `pnpm dev:token`                            | Mint a local bearer JWT (real Hydra client_credentials grant)                                                             |
| `pnpm build`                                | Build all buildable packages/apps                                                                                         |
| `pnpm lint`                                 | ESLint across the workspace                                                                                               |
| `pnpm typecheck`                            | `tsc --noEmit` across the workspace                                                                                       |
| `pnpm test`                                 | Test runner                                                                                                               |
| `pnpm arch`                                 | Dependency-cruiser fitness functions (layering/cycles/boundaries)                                                         |
| `pnpm governance`                           | Repository governance checks (docs/governance/03)                                                                         |
| `pnpm dup`                                  | Duplicate-code detection (jscpd)                                                                                          |
| `pnpm format` / `pnpm format:check`         | Prettier write / verify                                                                                                   |
| `pnpm gen`                                  | Scaffold a new `@platform/*` package                                                                                      |
| `pnpm changeset`                            | Record a release intent for a shared package                                                                              |

## Git hooks

Husky installs on `pnpm install` (`prepare` script): `pre-commit` runs lint-staged (ESLint + Prettier
on staged files), `commit-msg` enforces Conventional Commits via commitlint.
