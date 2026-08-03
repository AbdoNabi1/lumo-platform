-- Sprint 3.1 (Finance Platform, ADR-0024 / D-075) — new `finance` schema.
-- Additive & expand-only (doc 15 §2.4): a new PostgreSQL schema + tables; no change to any existing
-- context. The ledger, historical exchange rates, historical COGS snapshots and sealed financial
-- snapshots are IMMUTABLE / append-only — they carry `created_at` but no `updated_at`, and gain no
-- UPDATE/DELETE path in code (corrections are reversing journals; historical records never change).
-- CHECK constraints below encode invariants Prisma cannot express (non-negative money, positive FX
-- rate). Generated offline (no database host in this environment); apply with `prisma migrate deploy`
-- against Postgres 16 in the first Docker-host session, after the init + catalog_sprint1 migrations.

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "finance";

-- CreateTable: accounts (chart of accounts — reference data, mutable name/active; type immutable).
CREATE TABLE "finance"."accounts" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable: cost_centers.
CREATE TABLE "finance"."cost_centers" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cost_centers_pkey" PRIMARY KEY ("id")
);

-- CreateTable: expense_categories.
CREATE TABLE "finance"."expense_categories" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "custom" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "expense_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable: expenses (immutable once recorded).
CREATE TABLE "finance"."expenses" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "category_ref" TEXT NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "incurred_at" TIMESTAMP(3) NOT NULL,
    "description" TEXT,
    "cost_center_ref" TEXT,
    "recurring" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "expenses_amount_minor_nonneg" CHECK ("amount_minor" >= 0)
);

-- CreateTable: budgets.
CREATE TABLE "finance"."budgets" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "planned_minor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "period_key" TEXT NOT NULL,
    "department_ref" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "budgets_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "budgets_planned_minor_nonneg" CHECK ("planned_minor" >= 0)
);

-- CreateTable: tax_profiles (rates as JSONB, owned by the aggregate).
CREATE TABLE "finance"."tax_profiles" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "rates" JSONB NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tax_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable: fiscal_periods (status open→closed).
CREATE TABLE "finance"."fiscal_periods" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "period_key" TEXT NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fiscal_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable: exchange_rates (IMMUTABLE historical — append-only, no updated_at).
CREATE TABLE "finance"."exchange_rates" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "from_currency" TEXT NOT NULL,
    "to_currency" TEXT NOT NULL,
    "rate_scaled" INTEGER NOT NULL,
    "scale" INTEGER NOT NULL,
    "effective_date" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exchange_rates_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "exchange_rates_rate_scaled_positive" CHECK ("rate_scaled" > 0),
    CONSTRAINT "exchange_rates_scale_nonneg" CHECK ("scale" >= 0)
);

-- CreateTable: cogs_snapshots (IMMUTABLE, effective-dated — append-only).
CREATE TABLE "finance"."cogs_snapshots" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "product_ref" TEXT NOT NULL,
    "variant_ref" TEXT,
    "components" JSONB NOT NULL,
    "currency" TEXT NOT NULL,
    "effective_from" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cogs_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable: journals (IMMUTABLE double-entry posting — append-only).
CREATE TABLE "finance"."journals" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "reference" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "fiscal_period_ref" TEXT,
    "reversal_of" TEXT,
    "memo" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "journals_pkey" PRIMARY KEY ("id")
);

-- CreateTable: journal_lines (owned by the journal aggregate; text PK "<journalId>:<index>").
CREATE TABLE "finance"."journal_lines" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "journal_id" UUID NOT NULL,
    "account_ref" TEXT NOT NULL,
    "direction" TEXT NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "cost_center_ref" TEXT,
    "memo" TEXT,

    CONSTRAINT "journal_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "journal_lines_amount_minor_nonneg" CHECK ("amount_minor" >= 0)
);

-- CreateTable: financial_snapshots (IMMUTABLE seal — append-only; signed figures allowed).
CREATE TABLE "finance"."financial_snapshots" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "period_key" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "revenue_minor" INTEGER NOT NULL,
    "cogs_minor" INTEGER NOT NULL,
    "gross_profit_minor" INTEGER NOT NULL,
    "expenses_minor" INTEGER NOT NULL,
    "net_profit_minor" INTEGER NOT NULL,
    "taken_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "financial_snapshots_pkey" PRIMARY KEY ("id")
);

-- Indexes & uniques (tenant-led per ADR-0008).
CREATE UNIQUE INDEX "accounts_tenant_id_code_key" ON "finance"."accounts"("tenant_id", "code");
CREATE INDEX "accounts_tenant_id_type_idx" ON "finance"."accounts"("tenant_id", "type");
CREATE UNIQUE INDEX "cost_centers_tenant_id_code_key" ON "finance"."cost_centers"("tenant_id", "code");
CREATE UNIQUE INDEX "expense_categories_tenant_id_code_key" ON "finance"."expense_categories"("tenant_id", "code");
CREATE INDEX "expenses_tenant_id_category_ref_idx" ON "finance"."expenses"("tenant_id", "category_ref");
CREATE INDEX "expenses_tenant_id_incurred_at_idx" ON "finance"."expenses"("tenant_id", "incurred_at");
CREATE INDEX "budgets_tenant_id_scope_period_key_idx" ON "finance"."budgets"("tenant_id", "scope", "period_key");
CREATE INDEX "tax_profiles_tenant_id_active_idx" ON "finance"."tax_profiles"("tenant_id", "active");
CREATE UNIQUE INDEX "fiscal_periods_tenant_id_period_key_key" ON "finance"."fiscal_periods"("tenant_id", "period_key");
CREATE INDEX "fiscal_periods_tenant_id_status_idx" ON "finance"."fiscal_periods"("tenant_id", "status");
CREATE INDEX "exchange_rates_tenant_id_from_currency_to_currency_effective_date_idx" ON "finance"."exchange_rates"("tenant_id", "from_currency", "to_currency", "effective_date");
CREATE INDEX "cogs_snapshots_tenant_id_product_ref_effective_from_idx" ON "finance"."cogs_snapshots"("tenant_id", "product_ref", "effective_from");
CREATE INDEX "journals_tenant_id_occurred_at_idx" ON "finance"."journals"("tenant_id", "occurred_at");
CREATE INDEX "journals_tenant_id_fiscal_period_ref_idx" ON "finance"."journals"("tenant_id", "fiscal_period_ref");
CREATE INDEX "journal_lines_tenant_id_account_ref_idx" ON "finance"."journal_lines"("tenant_id", "account_ref");
CREATE INDEX "journal_lines_journal_id_idx" ON "finance"."journal_lines"("journal_id");
CREATE INDEX "financial_snapshots_tenant_id_period_key_idx" ON "finance"."financial_snapshots"("tenant_id", "period_key");

-- AddForeignKey: journal_lines → journals (INSIDE the aggregate; the only FK in `finance`).
ALTER TABLE "finance"."journal_lines"
    ADD CONSTRAINT "journal_lines_journal_id_fkey"
    FOREIGN KEY ("journal_id") REFERENCES "finance"."journals"("id") ON DELETE CASCADE ON UPDATE CASCADE;
