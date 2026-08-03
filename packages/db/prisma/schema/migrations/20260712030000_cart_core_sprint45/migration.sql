-- Sprint 4.5 (Cart Core) -- guest carts + item snapshots.
-- Additive & expand-only (doc 15 2.4): relax `customer_ref` to nullable and add a nullable `session_ref`
-- (a cart is guest-owned via session_ref OR customer-owned via customer_ref), plus nullable snapshot
-- columns on cart_items. No existing row is invalidated. Cart holds only references + snapshots (unit
-- price from Pricing, available stock from Inventory) -- it computes no totals/stock/tax. `customer_ref`,
-- `session_ref`, `product_ref` are bare ids (no cross-context FKs, D-002). Generated offline (no database
-- host); apply with `prisma migrate deploy` against Postgres 16 after the prior cart migration.

-- AlterTable: carts -- guest support.
ALTER TABLE "cart"."carts" ALTER COLUMN "customer_ref" DROP NOT NULL;
ALTER TABLE "cart"."carts" ADD COLUMN "session_ref" TEXT;

-- AlterTable: cart_items -- inventory snapshot + free-form metadata.
ALTER TABLE "cart"."cart_items" ADD COLUMN "inventory_snapshot" INTEGER;
ALTER TABLE "cart"."cart_items" ADD COLUMN "metadata" JSONB;
