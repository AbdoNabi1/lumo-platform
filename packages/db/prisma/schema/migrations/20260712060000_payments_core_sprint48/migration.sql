-- Sprint 4.8 (Payments Core) -- full payment lifecycle + PSP reference + attempts + webhook idempotency.
-- Additive & expand-only (doc 15 2.4): new nullable/defaulted columns on the EXISTING payment_intents table
-- + a new processed_webhooks table. No existing row is invalidated; this only WIDENS the domain-enforced
-- `status` string set (no schema change to it) and stores the PSP reference, tokenized method, authorized
-- amount and the append-only attempt/transaction log. Card data NEVER touches these tables (G-27) — only PSP
-- tokens/references. Payments owns the payment lifecycle only: it creates no orders, prices/taxes/ships
-- nothing, reserves no stock, and modifies no checkout/cart. All *_ref columns are bare ids (no FKs, D-002).
-- Generated offline (no database host); apply with `prisma migrate deploy` after the prior payments migration.

-- AlterTable: payment_intents -- lifecycle reference + attempt columns.
ALTER TABLE "payments"."payment_intents" ADD COLUMN "psp_reference" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "payments"."payment_intents" ADD COLUMN "payment_method" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "payments"."payment_intents" ADD COLUMN "authorized_amount_minor" INTEGER;
ALTER TABLE "payments"."payment_intents" ADD COLUMN "attempts" JSONB NOT NULL DEFAULT '[]';

-- CreateTable: processed_webhooks -- webhook idempotency ledger (ADR-0005 inbox family; replay-safe).
CREATE TABLE "payments"."processed_webhooks" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "webhook_event_id" TEXT NOT NULL,
    "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "processed_webhooks_pkey" PRIMARY KEY ("id")
);
-- The unique key makes webhook processing idempotent: a duplicate insert is rejected, so the handler no-ops.
CREATE UNIQUE INDEX "processed_webhooks_tenant_id_provider_webhook_event_id_key" ON "payments"."processed_webhooks"("tenant_id", "provider", "webhook_event_id");
