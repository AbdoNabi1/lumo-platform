-- Sprint 4.10 (Shipping Core) -- NEW `shipping` schema (carrier shipment + label + tracking lifecycle).
-- Additive & expand-only (doc 15 2.4): a new PostgreSQL schema + two tables; no change to any existing context.
-- Shipping owns the carrier shipment lifecycle only — it modifies no order/fulfillment, moves no stock, captures
-- no payment, and calculates no price/tax/checkout total. The composite state (packages, label reference,
-- tracking history, delivery estimate, attempt log) is JSONB on the single row. `fulfillment_ref`/`order_ref`
-- are bare ids (no cross-context FK, D-002); labels carry only the carrier label id + tracking number (no bytes,
-- rates or PII). Generated offline (no database host); apply with `prisma migrate deploy`.

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "shipping";

-- CreateTable: shipments (status is domain-enforced; append-only tracking history + attempts in JSONB).
CREATE TABLE "shipping"."shipments" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "fulfillment_ref" TEXT NOT NULL,
    "order_ref" TEXT NOT NULL,
    "carrier" TEXT NOT NULL,
    "service" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "label" JSONB NOT NULL DEFAULT '{}',
    "tracking_number" TEXT,
    "packages" JSONB NOT NULL DEFAULT '[]',
    "tracking_events" JSONB NOT NULL DEFAULT '[]',
    "delivery_estimate" JSONB NOT NULL DEFAULT '{}',
    "delivered_at" TIMESTAMP(3),
    "attempts" JSONB NOT NULL DEFAULT '[]',
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shipments_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "shipments_tenant_id_fulfillment_ref_idx" ON "shipping"."shipments"("tenant_id", "fulfillment_ref");
CREATE INDEX "shipments_tenant_id_order_ref_idx" ON "shipping"."shipments"("tenant_id", "order_ref");
CREATE INDEX "shipments_tenant_id_status_idx" ON "shipping"."shipments"("tenant_id", "status");

-- CreateTable: processed_webhooks (idempotency ledger, ADR-0005 inbox family; replay-safe).
CREATE TABLE "shipping"."processed_webhooks" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "carrier" TEXT NOT NULL,
    "webhook_event_id" TEXT NOT NULL,
    "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "processed_webhooks_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "processed_webhooks_tenant_id_carrier_webhook_event_id_key" ON "shipping"."processed_webhooks"("tenant_id", "carrier", "webhook_event_id");
