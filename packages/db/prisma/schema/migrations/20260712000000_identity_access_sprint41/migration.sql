-- Sprint 4.1 (Identity Core) -- access identity: Users, Organizations, Memberships.
-- Additive & expand-only (doc 15 2.4): three new tables in the EXISTING `identity` schema; no change
-- to any existing table (Customer/Address/ConsentRecord untouched). Identity owns *who exists, where
-- they belong, and in what role* -- NOT permission evaluation (Keto / ADR-0007/0023) nor tenancy
-- (ADR-0008; `tenant_id` is a bare reference). Membership `user_id`/`organization_id` are bare
-- aggregate references -- NO cross-aggregate foreign keys (D-002). Uniqueness is per tenant (ADR-0008).
-- `version` supports optimistic locking (ADR-0003; starts at 0, the domain persists 1 on create).
-- Generated offline (no database host in this environment); apply with `prisma migrate deploy` against
-- Postgres 16 after the init + catalog_sprint1 + finance_sprint31 migrations.

-- CreateTable: users (platform/staff users -- distinct from customers).
CREATE TABLE "identity"."users" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable: organizations (workspaces within a tenant).
CREATE TABLE "identity"."organizations" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "organizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable: memberships (user <-> organization edge with a role NAME reference).
CREATE TABLE "identity"."memberships" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "user_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "role" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "memberships_pkey" PRIMARY KEY ("id")
);

-- Email is unique PER TENANT (ADR-0008); slug likewise; one membership per (tenant, user, org).
CREATE UNIQUE INDEX "users_tenant_id_email_key" ON "identity"."users"("tenant_id", "email");
CREATE UNIQUE INDEX "organizations_tenant_id_slug_key" ON "identity"."organizations"("tenant_id", "slug");
CREATE UNIQUE INDEX "memberships_tenant_id_user_id_organization_id_key" ON "identity"."memberships"("tenant_id", "user_id", "organization_id");
CREATE INDEX "memberships_tenant_id_organization_id_idx" ON "identity"."memberships"("tenant_id", "organization_id");
