-- Sprint 4.7 (Orders Core) -- full lifecycle snapshots on the order row.
-- Additive & expand-only (doc 15 2.4): new nullable/defaulted columns on the EXISTING orders table. No
-- existing row is invalidated. Order status stays DERIVED from the append-only order_events history (never a
-- column) — this sprint only widens the set of allowed `order_events.type` values (a domain-enforced string,
-- no schema change) and stores the purchase snapshots Orders copies from Checkout. Orders owns the purchase
-- lifecycle only: it captures no payment, reserves no stock, and (re)calculates no price/tax/shipping. All
-- *_ref columns are bare ids (no cross-context FKs, D-002). Generated offline (no database host); apply with
-- `prisma migrate deploy` after the prior orders migration.

-- AlterTable: orders -- reference + snapshot columns.
ALTER TABLE "orders"."orders" ADD COLUMN "checkout_ref" TEXT;
ALTER TABLE "orders"."orders" ADD COLUMN "payment_ref" TEXT;
ALTER TABLE "orders"."orders" ADD COLUMN "fulfillment_ref" TEXT;
ALTER TABLE "orders"."orders" ADD COLUMN "billing_address" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "orders"."orders" ADD COLUMN "totals" JSONB NOT NULL DEFAULT '{}';
