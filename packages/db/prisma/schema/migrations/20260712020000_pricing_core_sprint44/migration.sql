-- Sprint 4.4 (Pricing Core) -- enrich Price + add TaxClass & PricingRule.
-- Additive & expand-only (doc 15 2.4): new NULLABLE columns on the EXISTING prices table (safe expand)
-- + two new tables in the EXISTING `pricing` schema. Pricing owns price DETERMINATION + publication only.
-- The tax RATE/calculation stays Finance (ADR-0024); checkout-time promotions are NOT here. `tax_class_ref`
-- and `price_list_ref` are bare ids (no cross-context/cross-aggregate FKs, D-002). Generated offline (no
-- database host); apply with `prisma migrate deploy` against Postgres 16 after the prior pricing migration.

-- AlterTable: prices -- base price keeps `amount_minor`; add compare-at, cost, effective window, tax class, status.
ALTER TABLE "pricing"."prices" ADD COLUMN "compare_at_minor" INTEGER;
ALTER TABLE "pricing"."prices" ADD COLUMN "cost_minor" INTEGER;
ALTER TABLE "pricing"."prices" ADD COLUMN "effective_from" TIMESTAMP(3);
ALTER TABLE "pricing"."prices" ADD COLUMN "effective_to" TIMESTAMP(3);
ALTER TABLE "pricing"."prices" ADD COLUMN "tax_class_ref" UUID;
ALTER TABLE "pricing"."prices" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'draft';
CREATE INDEX "prices_tenant_id_status_idx" ON "pricing"."prices"("tenant_id", "status");

-- CreateTable: tax_classes (classification only; the rate is Finance's, ADR-0024).
CREATE TABLE "pricing"."tax_classes" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tax_classes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "tax_classes_tenant_id_code_key" ON "pricing"."tax_classes"("tenant_id", "code");

-- CreateTable: pricing_rules (list-price adjustment; NOT a checkout promotion engine).
CREATE TABLE "pricing"."pricing_rules" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "price_list_ref" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "value" INTEGER NOT NULL,
    "priority" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pricing_rules_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "pricing_rules_tenant_id_price_list_ref_priority_idx" ON "pricing"."pricing_rules"("tenant_id", "price_list_ref", "priority");
