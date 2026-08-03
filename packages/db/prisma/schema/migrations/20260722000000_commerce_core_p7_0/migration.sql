-- Phase 7.0 (Commerce Core Foundation) — gap-only sprint (Rule-1 recon found Product/Variant/Brand/
-- Category/Price/Inventory already fully built in Sprints 1.1/1.2/4.2/4.3/4.4; this migration covers
-- only the genuine new/missing pieces: the Collection aggregate + soft-delete columns Pricing was
-- missing). Additive & expand-only (doc 15 §2.4); no destructive change. Generated offline (no
-- database host in this environment); apply with `prisma migrate deploy` against Postgres 16.

-- CreateTable: collections (new aggregate — merchant-curated manual product grouping).
CREATE TABLE "catalog"."collections" (
    "id" UUID NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "publish_state" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "collections_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "collections_tenant_id_slug_key" ON "catalog"."collections"("tenant_id", "slug");
CREATE INDEX "collections_tenant_id_publish_state_idx" ON "catalog"."collections"("tenant_id", "publish_state");

-- CreateTable: collection_items (owned by Collection; product_id is a bare cross-aggregate id, never
-- an FK). "id" is TEXT, not UUID: the mapper derives it deterministically as "<collectionId>:<productId>"
-- (no per-item entity identity exists in the domain — Collection holds a bare ProductRef[]).
CREATE TABLE "catalog"."collection_items" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "collection_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,

    CONSTRAINT "collection_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "collection_items_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "catalog"."collections"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "collection_items_tenant_id_collection_id_product_id_key" ON "catalog"."collection_items"("tenant_id", "collection_id", "product_id");
CREATE INDEX "collection_items_collection_id_position_idx" ON "catalog"."collection_items"("collection_id", "position");

-- AlterTable: prices — soft-delete column (Product/Brand/Category/PriceList already have this; Price
-- was missing it, needed for the new PriceRepository.delete port method).
ALTER TABLE "pricing"."prices" ADD COLUMN "deleted_at" TIMESTAMP(3);

-- AlterTable: tax_classes — soft-delete column (same reason).
ALTER TABLE "pricing"."tax_classes" ADD COLUMN "deleted_at" TIMESTAMP(3);
