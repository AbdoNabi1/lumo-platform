# Sprint 4.1 — Identity Core (Implementation Report)

**Date:** 2026-07-12 · **Context:** `services/identity` (`@platform/identity`) · **Status:** Delivered, gates green

## 1. Scope decision (Option A — final architecture decision)

The mission named Users, Organizations, Tenants, Membership, Roles, Permissions, and Authentication /
Authorization contracts. A search-before-create pass (Repository Bible / Rule 1) found:

- `services/identity` already implements the **Customer** (shopper) vertical — left untouched.
- **Roles / Permissions / Authorization** are owned by **Keto** (ADR-0007 admin-rbac-seam, ADR-0023
  zero-trust) with `AccessControl` / `Permission` in `@platform/contracts`.
- **Tenancy** is owned by **ADR-0008**; **auth/authz contracts** live in `@platform/contracts`.

Per **Option A** (the ratified decision), Identity owns **only** User, Organization, and Membership, and
**references** `tenantId`, `RoleName`, and the `AccessControl` contracts. It does **not** own or duplicate
the authorization engine, policy engine, or tenancy engine. No new ADR; no architecture redesign.

## 2. What was built (additive to the existing Customer vertical)

| Layer           | Artifacts                                                                                                                                                                                                                                                                                                                                                                                                 |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Domain**      | `User` (active\|deactivated), `Organization` (active\|archived), `Membership` (role NAME reference); VOs `RoleName`, `OrganizationSlug` (reused `Email`); 6 domain events. Fallible transitions return `Result`; `reconstitute` carries `version` (G-12).                                                                                                                                                 |
| **Application** | `CreateUser` / `RenameUser` / `DeactivateUser`, `CreateOrganization` / `ArchiveOrganization`, `AddMembership` / `ChangeMembershipRole`. Uniqueness + existence checks inside the unit of work; no authorization in use cases (authorized at the admin facade).                                                                                                                                            |
| **Ports**       | `UserRepository`, `OrganizationRepository`, `MembershipRepository` (tx-scoped, uniqueness lookups).                                                                                                                                                                                                                                                                                                       |
| **Persistence** | `identity.prisma` models `User` / `Organization` / `Membership` (each `tenant_id`, `version`, per-tenant unique index, **no cross-aggregate FK**, D-002); migration `20260712000000_identity_access_sprint41`; mappers persisting `version: 1` on create; Prisma repositories with optimistic locking + same-transaction outbox (ADR-0003); in-memory adapters.                                           |
| **Events**      | Extended `IdentityEventTranslator` → `identity.user.created`, `identity.user.updated`, `identity.user.deactivated`, `identity.organization.created`, `identity.membership.created`, `identity.membership.role_changed`. All `<context>.<aggregate>.<event>`; PII-free (ADR-0006). `IDENTITY_PUBLISHED_EVENTS` exported for runtime verification. **No `identity.permission.*`** — permissions are Keto's. |
| **HTTP API**    | `AccessController` (framework-agnostic) → `AccessAdminController` facade (AdminGuard, ADR-0007) → 7 versioned zod `RouteDefinition`s under `/api/v1/{users,organizations,memberships}` in `apps/admin`. Subject derived from the principal.                                                                                                                                                               |
| **Runtime**     | `identityModule()` (validates `DATABASE_URL` + published-event contract, fail-closed) registered first in `createPlatformRuntime()`.                                                                                                                                                                                                                                                                      |
| **Tests**       | Domain (`access.test.ts`), application e2e (`access-flow.e2e.test.ts`), gated Postgres integration (`prisma-access-repositories.integration.test.ts`), admin HTTP e2e (users/org/membership through transport → guard → Identity).                                                                                                                                                                        |

## 3. Boundaries honored

- Identity imports **no** business context (Catalog/Orders/Payments/Inventory/Analytics/Finance) — verified
  by `pnpm arch` (0 violations). It depends only on the kernel, contracts, repository, messaging, db, and
  `@platform/http` at the edges.
- `tenantId` is a bare reference on every aggregate/row; `userId`/`organizationId` on `Membership` are bare
  references (no FK). Roles are name references; permission evaluation is never performed here.

## 4. Verification (all green)

- **Typecheck:** identity, `@platform/db`, `apps/admin`, `apps/runtime` — 0 errors.
- **Tests:** identity 25 passed (+3 gated integration skipped offline), admin 19, runtime 20.
- **Architecture:** `pnpm arch` 0 violations (727 modules).
- **Governance:** `pnpm governance` 0 blocking; ratchets advanced (`governance:update`) and index regenerated
  (`governance:index`).
- **Duplication:** `jscpd` 2.49% lines / 2.75% tokens — under the 3.2% budget (no new identity clones).

## 5. Deferred / gated (not faked)

- Postgres + ClickHouse are unavailable on this host: the repository integration suite is honestly gated on
  `DATABASE_URL_TEST` and skips offline. Migration applies with `prisma migrate deploy` on the first
  Docker-capable session.
- Session/MFA/token events and the Keto-owned `identity.role.*` / `identity.permission.*` events remain in the
  design catalog (Sections 2–3 of doc 20) and are **out of Identity's ownership** by Option A.
