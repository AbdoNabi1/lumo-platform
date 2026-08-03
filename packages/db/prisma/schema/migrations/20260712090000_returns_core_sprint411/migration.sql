-- Sprint 4.11 (Returns/RMA Core) -- NEW `returns` schema (return request + inspection + resolution lifecycle).
-- Additive & expand-only (doc 15 2.4): a new PostgreSQL schema + two tables; no change to any existing context.
-- Returns owns the RMA lifecycle only — it captures no refund, moves no stock, and modifies no
-- order/shipment/fulfillment. The composite state (items, inspection results, approval, resolution decision,
-- attempt log) is JSONB on the single row. `order_ref`/`customer_ref` are bare ids (no cross-context FK, D-002);
-- refund amounts are recorded (provided by Orders/Payments), never calculated here, and no card/rate/PII data
-- appears. Generated offline (no database host); apply with `prisma migrate deploy`.

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "returns";

-- CreateTable: return_requests (status is domain-enforced; append-only inspections + attempts in JSONB).
CREATE TABLE "returns"."return_requests" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "order_ref" TEXT NOT NULL,
    "customer_ref" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "rma_number" TEXT,
    "items" JSONB NOT NULL DEFAULT '[]',
    "approval" JSONB NOT NULL DEFAULT '{}',
    "inspections" JSONB NOT NULL DEFAULT '[]',
    "refund_decision" JSONB NOT NULL DEFAULT '{}',
    "attempts" JSONB NOT NULL DEFAULT '[]',
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "return_requests_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "return_requests_tenant_id_order_ref_idx" ON "returns"."return_requests"("tenant_id", "order_ref");
CREATE INDEX "return_requests_tenant_id_status_idx" ON "returns"."return_requests"("tenant_id", "status");

-- CreateTable: processed_callbacks (idempotency ledger, ADR-0005 inbox family; replay-safe warehouse callbacks).
CREATE TABLE "returns"."processed_callbacks" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "callback_id" TEXT NOT NULL,
    "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "processed_callbacks_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "processed_callbacks_tenant_id_source_callback_id_key" ON "returns"."processed_callbacks"("tenant_id", "source", "callback_id");
