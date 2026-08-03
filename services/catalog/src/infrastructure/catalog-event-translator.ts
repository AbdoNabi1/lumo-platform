import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { BrandCreated } from "../domain/events/brand-created.event";
import { BrandDeleted } from "../domain/events/brand-deleted.event";
import { BrandUpdated } from "../domain/events/brand-updated.event";
import { CategoryCreated } from "../domain/events/category-created.event";
import { CategoryDeleted } from "../domain/events/category-deleted.event";
import { CategoryMoved } from "../domain/events/category-moved.event";
import { CollectionCreated } from "../domain/events/collection-created.event";
import { CollectionDeleted } from "../domain/events/collection-deleted.event";
import { CollectionProductAdded } from "../domain/events/collection-product-added.event";
import { CollectionProductRemoved } from "../domain/events/collection-product-removed.event";
import { CollectionProductsReordered } from "../domain/events/collection-products-reordered.event";
import { CollectionPublished } from "../domain/events/collection-published.event";
import { CollectionRenamed } from "../domain/events/collection-renamed.event";
import { CollectionUnpublished } from "../domain/events/collection-unpublished.event";
import { ProductArchived } from "../domain/events/product-archived.event";
import { ProductCategorized } from "../domain/events/product-categorized.event";
import { ProductCreated } from "../domain/events/product-created.event";
import { ProductMediaAttached } from "../domain/events/product-media-attached.event";
import { ProductMediaDetached } from "../domain/events/product-media-detached.event";
import { ProductMediaReordered } from "../domain/events/product-media-reordered.event";
import { ProductPublished } from "../domain/events/product-published.event";
import { ProductDeleted } from "../domain/events/product-deleted.event";
import { ProductUnpublished } from "../domain/events/product-unpublished.event";
import { ProductUpdated } from "../domain/events/product-updated.event";
import { ProductVariantAdded } from "../domain/events/product-variant-added.event";
import { ProductVariantRemoved } from "../domain/events/product-variant-removed.event";
import { ProductVariantUpdated } from "../domain/events/product-variant-updated.event";

/**
 * Maps Catalog domain events to integration events (keeps the domain pure). Every mapped payload is
 * the event's own `data`, which is tenant-scoped by the outbox envelope (ADR-0004) and PII-free
 * (ADR-0006) — catalog identifiers (sku, slug, ids) and names only.
 */
export class CatalogEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof ProductCreated) {
      return { type: "catalog.product.created", eventVersion: 1, aggregateType: "product", payload: event.data };
    }
    if (event instanceof ProductPublished) {
      return { type: "catalog.product.published", eventVersion: 1, aggregateType: "product", payload: event.data };
    }
    if (event instanceof ProductUpdated) {
      return { type: "catalog.product.updated", eventVersion: 1, aggregateType: "product", payload: event.data };
    }
    if (event instanceof ProductUnpublished) {
      return { type: "catalog.product.unpublished", eventVersion: 1, aggregateType: "product", payload: event.data };
    }
    if (event instanceof ProductArchived) {
      return { type: "catalog.product.archived", eventVersion: 1, aggregateType: "product", payload: event.data };
    }
    if (event instanceof ProductVariantAdded) {
      return { type: "catalog.product.variant_added", eventVersion: 1, aggregateType: "product", payload: event.data };
    }
    if (event instanceof ProductVariantRemoved) {
      return { type: "catalog.product.variant_removed", eventVersion: 1, aggregateType: "product", payload: event.data };
    }
    if (event instanceof ProductCategorized) {
      return { type: "catalog.product.categorized", eventVersion: 1, aggregateType: "product", payload: event.data };
    }
    if (event instanceof ProductMediaAttached) {
      return { type: "catalog.product.media_attached", eventVersion: 1, aggregateType: "product", payload: event.data };
    }
    if (event instanceof ProductMediaDetached) {
      return { type: "catalog.product.media_detached", eventVersion: 1, aggregateType: "product", payload: event.data };
    }
    if (event instanceof ProductMediaReordered) {
      return { type: "catalog.product.media_reordered", eventVersion: 1, aggregateType: "product", payload: event.data };
    }
    if (event instanceof BrandCreated) {
      return { type: "catalog.brand.created", eventVersion: 1, aggregateType: "brand", payload: event.data };
    }
    if (event instanceof BrandUpdated) {
      return { type: "catalog.brand.updated", eventVersion: 1, aggregateType: "brand", payload: event.data };
    }
    if (event instanceof CategoryCreated) {
      return { type: "catalog.category.created", eventVersion: 1, aggregateType: "category", payload: event.data };
    }
    if (event instanceof CategoryMoved) {
      return { type: "catalog.category.moved", eventVersion: 1, aggregateType: "category", payload: event.data };
    }
    if (event instanceof ProductDeleted) {
      return { type: "catalog.product.deleted", eventVersion: 1, aggregateType: "product", payload: event.data };
    }
    if (event instanceof ProductVariantUpdated) {
      return { type: "catalog.product.variant_updated", eventVersion: 1, aggregateType: "product", payload: event.data };
    }
    if (event instanceof BrandDeleted) {
      return { type: "catalog.brand.deleted", eventVersion: 1, aggregateType: "brand", payload: event.data };
    }
    if (event instanceof CategoryDeleted) {
      return { type: "catalog.category.deleted", eventVersion: 1, aggregateType: "category", payload: event.data };
    }
    if (event instanceof CollectionCreated) {
      return { type: "catalog.collection.created", eventVersion: 1, aggregateType: "collection", payload: event.data };
    }
    if (event instanceof CollectionRenamed) {
      return { type: "catalog.collection.renamed", eventVersion: 1, aggregateType: "collection", payload: event.data };
    }
    if (event instanceof CollectionDeleted) {
      return { type: "catalog.collection.deleted", eventVersion: 1, aggregateType: "collection", payload: event.data };
    }
    if (event instanceof CollectionPublished) {
      return { type: "catalog.collection.published", eventVersion: 1, aggregateType: "collection", payload: event.data };
    }
    if (event instanceof CollectionUnpublished) {
      return { type: "catalog.collection.unpublished", eventVersion: 1, aggregateType: "collection", payload: event.data };
    }
    if (event instanceof CollectionProductAdded) {
      return { type: "catalog.collection.product_added", eventVersion: 1, aggregateType: "collection", payload: event.data };
    }
    if (event instanceof CollectionProductRemoved) {
      return { type: "catalog.collection.product_removed", eventVersion: 1, aggregateType: "collection", payload: event.data };
    }
    if (event instanceof CollectionProductsReordered) {
      return { type: "catalog.collection.products_reordered", eventVersion: 1, aggregateType: "collection", payload: event.data };
    }
    return undefined;
  }
}

/**
 * The canonical integration-event contract Catalog publishes. Every type is `<context>.<aggregate>.<event>`
 * (platform contract; runtime-verified by `catalogModule`). Catalog publishes product-information facts
 * only — no stock (Inventory), price (Pricing) or checkout events.
 */
export const CATALOG_PUBLISHED_EVENTS = [
  "catalog.product.created",
  "catalog.product.updated",
  "catalog.product.published",
  "catalog.product.unpublished",
  "catalog.product.archived",
  "catalog.product.variant_added",
  "catalog.product.variant_removed",
  "catalog.product.categorized",
  "catalog.product.media_attached",
  "catalog.product.media_detached",
  "catalog.product.media_reordered",
  "catalog.product.deleted",
  "catalog.product.variant_updated",
  "catalog.brand.created",
  "catalog.brand.updated",
  "catalog.brand.deleted",
  "catalog.category.created",
  "catalog.category.moved",
  "catalog.category.deleted",
  "catalog.collection.created",
  "catalog.collection.renamed",
  "catalog.collection.deleted",
  "catalog.collection.published",
  "catalog.collection.unpublished",
  "catalog.collection.product_added",
  "catalog.collection.product_removed",
  "catalog.collection.products_reordered",
] as const;
