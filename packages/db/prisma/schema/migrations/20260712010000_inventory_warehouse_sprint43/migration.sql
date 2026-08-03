-- Sprint 4.3 (Inventory Core) -- warehouse (stock-location) registry.
-- Additive & expand-only (doc 15 2.4): one new table in the EXISTING `inventory` schema; no change to
-- inventory_items or reservations. Inventory owns the location's existence + code + active flag; it owns
-- no stock itself (that is inventory_items). `code` is unique per tenant (ADR-0008). `version` supports
-- optimistic locking (ADR-0003; starts at 0, the domain persists 1 on create). Generated offline (no
-- database host in this environment); apply with `prisma migrate deploy` against Postgres 16 after the
-- prior inventory migration.

-- CreateTable: warehouses.
CREATE TABLE "inventory"."warehouses" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "warehouses_pkey" PRIMARY KEY ("id")
);

-- Warehouse code is unique PER TENANT (ADR-0008).
CREATE UNIQUE INDEX "warehouses_tenant_id_code_key" ON "inventory"."warehouses"("tenant_id", "code");
