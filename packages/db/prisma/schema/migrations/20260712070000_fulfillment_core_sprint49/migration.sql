-- Sprint 4.9 (Fulfillment Core) -- NEW `fulfillment` schema (fulfillment + shipment lifecycle).
-- Additive & expand-only (doc 15 2.4): a new PostgreSQL schema + two tables; no change to any existing
-- context. Fulfillment owns the fulfillment/shipment lifecycle only — it reserves/moves no stock, modifies
-- no order, captures no payment, and calculates no price/tax/shipping cost. The composite state (items,
-- packages, carrier reference, attempt log) is JSONB on the single row. `order_ref` is a bare id into Orders
-- (no cross-context FK, D-002). Generated offline (no database host); apply with `prisma migrate deploy`.

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "fulfillment";

-- CreateTable: fulfillment_orders (status is domain-enforced; append-only attempts in JSONB).
CREATE TABLE "fulfillment"."fulfillment_orders" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "order_ref" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "carrier_reference" JSONB NOT NULL DEFAULT '{}',
    "tracking_number" TEXT,
    "items" JSONB NOT NULL DEFAULT '[]',
    "packages" JSONB NOT NULL DEFAULT '[]',
    "delivered_at" TIMESTAMP(3),
    "attempts" JSONB NOT NULL DEFAULT '[]',
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "fulfillment_orders_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "fulfillment_orders_tenant_id_order_ref_idx" ON "fulfillment"."fulfillment_orders"("tenant_id", "order_ref");
CREATE INDEX "fulfillment_orders_tenant_id_status_idx" ON "fulfillment"."fulfillment_orders"("tenant_id", "status");

-- CreateTable: processed_carrier_webhooks (idempotency ledger, ADR-0005 inbox family; replay-safe).
CREATE TABLE "fulfillment"."processed_carrier_webhooks" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "carrier" TEXT NOT NULL,
    "webhook_event_id" TEXT NOT NULL,
    "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "processed_carrier_webhooks_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "processed_carrier_webhooks_tenant_id_carrier_webhook_event_id_key" ON "fulfillment"."processed_carrier_webhooks"("tenant_id", "carrier", "webhook_event_id");
