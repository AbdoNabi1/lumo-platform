-- Sprint 4.12 (Notifications Core) -- NEW `notifications` schema (message delivery lifecycle).
-- Additive & expand-only (doc 15 2.4): a new PostgreSQL schema + two tables; no change to any existing context.
-- Notifications owns the delivery lifecycle only — it sends NOTHING itself (external delivery is via outbound
-- provider ports). The composite state (recipient refs, channels, template, variables, retry policy, delivery
-- attempts, history) is JSONB on the single row. `source_ref` is a bare reference; the recipient JSONB stores
-- references only (no raw contact PII — the provider resolves email/phone at send time, ADR-0006). The unique
-- (tenant, idempotency_key) makes creation idempotent. Generated offline; apply with `prisma migrate deploy`.

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "notifications";

-- CreateTable: notifications (status is domain-enforced; append-only attempts + history in JSONB).
CREATE TABLE "notifications"."notifications" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "idempotency_key" TEXT NOT NULL,
    "source_ref" TEXT NOT NULL,
    "recipient" JSONB NOT NULL DEFAULT '{}',
    "channels" JSONB NOT NULL DEFAULT '[]',
    "channel_index" INTEGER NOT NULL DEFAULT 0,
    "template" JSONB NOT NULL DEFAULT '{}',
    "variables" JSONB NOT NULL DEFAULT '{}',
    "policy" JSONB NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL,
    "delivered_at" TIMESTAMP(3),
    "attempts" JSONB NOT NULL DEFAULT '[]',
    "history" JSONB NOT NULL DEFAULT '[]',
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "notifications_tenant_id_idempotency_key_key" ON "notifications"."notifications"("tenant_id", "idempotency_key");
CREATE INDEX "notifications_tenant_id_status_idx" ON "notifications"."notifications"("tenant_id", "status");

-- CreateTable: processed_callbacks (idempotency ledger, ADR-0005 inbox family; replay-safe provider callbacks).
CREATE TABLE "notifications"."processed_callbacks" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "callback_id" TEXT NOT NULL,
    "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "processed_callbacks_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "processed_callbacks_tenant_id_provider_callback_id_key" ON "notifications"."processed_callbacks"("tenant_id", "provider", "callback_id");
