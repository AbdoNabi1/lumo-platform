# lumo-platform

Monorepo for a premium educational-toys commerce platform. The architecture contract in
[`docs/architecture/`](docs/architecture/README.md) is the source of truth; the admin **UI is
frozen** ([`apps/admin/prototype/admin-dashboard.frozen.html`](apps/admin/prototype/admin-dashboard.frozen.html),
see also [`docs/ui/`](docs/ui/ADMIN_UI_SPEC.md) — do not edit, extend functionality only).

Current state: dozens of bounded-context services (catalog, pricing, inventory, cart, checkout,
orders, payments, identity, fulfillment, shipping, returns, notifications, finance, and more — see
[docs/PROJECT_STATE.md](docs/PROJECT_STATE.md)) are wired into one Runtime API (`apps/runtime`) and
an Admin facade (`apps/admin`). Phase 8 made this runnable end-to-end; Phase 8.1 closed most of the
remaining gaps — `pnpm dev` now boots the Storefront **and every Runtime process** (API + Worker +
Scheduler), most contexts gained a read/list HTTP route, and the storefront renders categories/
collections/inventory alongside products.

## Quick start

```bash
corepack enable          # use pnpm 9+
pnpm install
cp .env.example .env.local

pnpm dev:up:infra          # infra only (Postgres/Redis/Redpanda/Keto/Hydra/...), no containerized runtime
pnpm --filter @platform/db db:migrate:deploy
pnpm dev:seed              # demo tenant/catalog/customer/pricing/inventory

pnpm dev                   # storefront (:3000) + runtime api/worker/scheduler (:3080/:3081/:3082)
```

(`pnpm dev:up` — with the `runtime.` overlay — brings up a fully containerized alternative including
`runtime-api`/`runtime-worker`/`runtime-scheduler`; don't run it alongside `pnpm dev`, both bind the
same host ports. See [docs/development/SETUP.md](docs/development/SETUP.md) for both flows.)

Browser access:

- Storefront: <http://localhost:3000>
- Admin UI (frozen prototype, statically served): <http://localhost:3080/admin>
- Runtime API docs: <http://localhost:3080/docs>

See [docs/development/SETUP.md](docs/development/SETUP.md) for the full guide, including how to
mint a local bearer token (`pnpm dev:token`) to call the Runtime API directly.

## Tech

pnpm · Turborepo · Next.js 15 · React 19 · TypeScript 5 · Tailwind CSS v4 · Fastify 5 · Prisma ·
PostgreSQL · Redis · Redpanda (Kafka) · Ory Hydra/Kratos/Keto · Docker · GitHub Actions.

## Structure

| Path                    | What                                                                      |
| ----------------------- | ------------------------------------------------------------------------- |
| `apps/storefront`       | Next.js customer-facing app                                               |
| `apps/admin`            | Admin JSON API facade (embedded in the Runtime API) + frozen UI prototype |
| `apps/runtime`          | Composition root: API / worker / scheduler entrypoints                    |
| `apps/collector`        | Tracking event collector service                                          |
| `services/*`            | Bounded-context business logic (catalog, orders, payments, ...)           |
| `packages/*`            | Shared `@platform/*` packages (http, db, auth, contracts, ui, ...)        |
| `infrastructure/docker` | Dockerfiles + compose (base infra + runtime overlay)                      |
| `docs/*`                | Architecture, ADRs, UI (frozen), platform specs, implementation reports   |

Full map: [docs/development/FOLDER_STRUCTURE.md](docs/development/FOLDER_STRUCTURE.md) ·
Workspaces: [docs/development/WORKSPACE_GUIDE.md](docs/development/WORKSPACE_GUIDE.md) ·
Standards: [docs/development/CODING_STANDARDS.md](docs/development/CODING_STANDARDS.md) ·
Current sprint state: [docs/PROJECT_STATE.md](docs/PROJECT_STATE.md).

## Scripts

`pnpm dev` · `pnpm dev:up` / `pnpm dev:down` (full container stack) ·
`pnpm dev:up:infra` / `pnpm dev:down:infra` (infra only, pairs with `pnpm dev`) · `pnpm dev:seed` ·
`pnpm dev:token` · `pnpm build` ·
`pnpm lint` · `pnpm typecheck` · `pnpm test` · `pnpm arch` · `pnpm governance` · `pnpm dup` ·
`pnpm format` · `pnpm gen` · `pnpm changeset`.

## Git hooks

Husky installs on `pnpm install` (`prepare` script): `pre-commit` runs lint-staged (ESLint +
Prettier on staged files), `commit-msg` enforces Conventional Commits via commitlint.
