-- Sprint 4.6 (Checkout Core) -- rich checkout orchestration snapshots.
-- Additive & expand-only (doc 15 2.4): relax `customer_ref` to nullable (guest checkout) and add nullable/
-- defaulted snapshot columns to the EXISTING checkout_sessions table. No existing row is invalidated.
-- Checkout is an ORCHESTRATION context: it stores references + snapshots (address/pricing/inventory/tax/
-- shipping/promotion/totals) supplied by the owning contexts; it never reserves stock, prices, calculates
-- tax/shipping, creates orders or captures payments. All *_ref columns are bare ids (no cross-context FKs,
-- D-002). Generated offline (no database host); apply with `prisma migrate deploy` after the prior migration.

-- AlterTable: checkout_sessions -- guest support + rich snapshot columns (JSONB, `{}`/`[]` = unset).
ALTER TABLE "checkout"."checkout_sessions" ALTER COLUMN "customer_ref" DROP NOT NULL;
ALTER TABLE "checkout"."checkout_sessions" ADD COLUMN "session_ref" TEXT;
ALTER TABLE "checkout"."checkout_sessions" ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'USD';
ALTER TABLE "checkout"."checkout_sessions" ADD COLUMN "items" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "checkout"."checkout_sessions" ADD COLUMN "billing_address" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "checkout"."checkout_sessions" ADD COLUMN "shipping_address" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "checkout"."checkout_sessions" ADD COLUMN "shipping_selection" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "checkout"."checkout_sessions" ADD COLUMN "payment_selection" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "checkout"."checkout_sessions" ADD COLUMN "tax_minor" INTEGER;
ALTER TABLE "checkout"."checkout_sessions" ADD COLUMN "discount_minor" INTEGER;
ALTER TABLE "checkout"."checkout_sessions" ADD COLUMN "totals" JSONB NOT NULL DEFAULT '{}';
