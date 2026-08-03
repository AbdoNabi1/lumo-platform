-- Sprint 1 (Catalog Core) — additive extension of the `catalog` schema.
-- Expand-only (doc 15 §2.4): new nullable columns + a new `brands` table; no destructive change.
-- Generated offline (no database host in this environment); apply with `prisma migrate deploy`
-- against Postgres 16 in the first Docker-host session, after the init migration.

-- AlterTable: products — publishing workflow (scheduled), brand + category refs, options, SEO.
ALTER TABLE "catalog"."products" ADD COLUMN "scheduled_at" TIMESTAMP(3);
ALTER TABLE "catalog"."products" ADD COLUMN "brand_id" UUID;
ALTER TABLE "catalog"."products" ADD COLUMN "category_refs" TEXT[];
ALTER TABLE "catalog"."products" ADD COLUMN "options" JSONB;
ALTER TABLE "catalog"."products" ADD COLUMN "seo" JSONB;

-- AlterTable: product_variants — per-variant option selection (variant matrix).
ALTER TABLE "catalog"."product_variants" ADD COLUMN "selection" JSONB;

-- AlterTable: categories — hierarchy parent (bare id of the parent Category aggregate; never an FK).
ALTER TABLE "catalog"."categories" ADD COLUMN "parent_id" UUID;

-- CreateTable: brands (new aggregate).
CREATE TABLE "catalog"."brands" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "logo_ref" TEXT,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "brands_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "brands_tenant_id_slug_key" ON "catalog"."brands"("tenant_id", "slug");

-- CreateIndex
CREATE INDEX "products_tenant_id_brand_id_idx" ON "catalog"."products"("tenant_id", "brand_id");

-- CreateIndex
CREATE INDEX "categories_tenant_id_parent_id_idx" ON "catalog"."categories"("tenant_id", "parent_id");
