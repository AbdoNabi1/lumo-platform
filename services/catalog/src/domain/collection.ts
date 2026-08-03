import { AggregateRoot, BusinessRuleError, type ProductRef, type UniqueEntityId } from "@platform/domain";
import { CollectionCreated } from "./events/collection-created.event";
import { CollectionDeleted } from "./events/collection-deleted.event";
import { CollectionProductAdded } from "./events/collection-product-added.event";
import { CollectionProductRemoved } from "./events/collection-product-removed.event";
import { CollectionProductsReordered } from "./events/collection-products-reordered.event";
import { CollectionPublished } from "./events/collection-published.event";
import { CollectionRenamed } from "./events/collection-renamed.event";
import { CollectionUnpublished } from "./events/collection-unpublished.event";
import { PublishState } from "./value-objects/publish-state";
import type { Slug } from "./value-objects/slug";

interface CollectionProps {
  name: string;
  slug: Slug;
  status: PublishState;
  products: ProductRef[];
}

export interface NewCollection {
  readonly name: string;
  readonly slug: Slug;
}

/**
 * Catalog collection aggregate — a merchant-curated, manually-ordered grouping of products, distinct
 * from {@link Category} (taxonomic classification). References products by bare id ({@link ProductRef},
 * ADR-0001); Collection owns only the membership + display order, never the product itself. Rule-based
 * ("smart") collection evaluation is explicitly out of scope here (deferred to the Search/read-model
 * layer per `docs/architecture/22-context-map.md`'s Dynamic-Collections row) — this aggregate is
 * manual-membership only.
 */
export class Collection extends AggregateRoot<CollectionProps> {
  static create(id: UniqueEntityId, props: NewCollection, eventId: string, occurredAt: Date): Collection {
    const collection = new Collection(
      { name: props.name, slug: props.slug, status: PublishState.draft(), products: [] },
      id,
    );
    collection.addDomainEvent(
      new CollectionCreated({ eventId, aggregateId: id, occurredAt }, {
        name: props.name,
        slug: props.slug.value,
      }),
    );
    return collection;
  }

  /** Rebuilds a persisted collection — no events raised, persisted `version` carried (ADR-0003, G-12). */
  static reconstitute(
    id: UniqueEntityId,
    name: string,
    slug: Slug,
    status: PublishState,
    products: readonly ProductRef[],
    version: number,
  ): Collection {
    return new Collection({ name, slug, status, products: [...products] }, id, version);
  }

  rename(name: string, slug: Slug, eventId: string, occurredAt: Date): void {
    this.props.name = name;
    this.props.slug = slug;
    this.addDomainEvent(
      new CollectionRenamed({ eventId, aggregateId: this.id, occurredAt }, { name, slug: slug.value }),
    );
  }

  /** A product may belong to a collection at most once (idempotency guard). */
  addProduct(ref: ProductRef, eventId: string, occurredAt: Date): void {
    if (this.props.products.some((p) => p.value === ref.value)) {
      throw new BusinessRuleError(`Product "${ref.value}" is already in this collection`);
    }
    this.props.products.push(ref);
    this.addDomainEvent(
      new CollectionProductAdded({ eventId, aggregateId: this.id, occurredAt }, {
        slug: this.props.slug.value,
        productId: ref.value,
      }),
    );
  }

  removeProduct(productId: string, eventId: string, occurredAt: Date): void {
    const index = this.props.products.findIndex((p) => p.value === productId);
    if (index === -1) {
      throw new BusinessRuleError(`Product "${productId}" is not in this collection`);
    }
    this.props.products.splice(index, 1);
    this.addDomainEvent(
      new CollectionProductRemoved({ eventId, aggregateId: this.id, occurredAt }, {
        slug: this.props.slug.value,
        productId,
      }),
    );
  }

  /** Reorders to `orderedProductIds`, which must be an exact permutation of current membership. */
  reorderProducts(orderedProductIds: readonly string[], eventId: string, occurredAt: Date): void {
    const current = this.props.products;
    if (orderedProductIds.length !== current.length) {
      throw new BusinessRuleError("Reorder must list exactly the collection's current products");
    }
    const byId = new Map(current.map((p) => [p.value, p]));
    const next: ProductRef[] = [];
    for (const productId of orderedProductIds) {
      const ref = byId.get(productId);
      if (ref === undefined || next.includes(ref)) {
        throw new BusinessRuleError(`Reorder references an unknown or duplicate product "${productId}"`);
      }
      next.push(ref);
    }
    this.props.products = next;
    this.addDomainEvent(
      new CollectionProductsReordered({ eventId, aggregateId: this.id, occurredAt }, {
        slug: this.props.slug.value,
        productIds: next.map((p) => p.value),
      }),
    );
  }

  publish(eventId: string, occurredAt: Date): void {
    if (this.props.status.isPublished) {
      throw new BusinessRuleError("Collection is already published");
    }
    this.props.status = PublishState.published();
    this.addDomainEvent(
      new CollectionPublished({ eventId, aggregateId: this.id, occurredAt }, { slug: this.props.slug.value }),
    );
  }

  unpublish(eventId: string, occurredAt: Date): void {
    if (!this.props.status.isPublished) {
      throw new BusinessRuleError("Only a published collection can be unpublished");
    }
    this.props.status = PublishState.draft();
    this.addDomainEvent(
      new CollectionUnpublished({ eventId, aggregateId: this.id, occurredAt }, { slug: this.props.slug.value }),
    );
  }

  /** Marks the collection deleted (soft-delete is a persistence concern; this only raises the event). */
  delete(eventId: string, occurredAt: Date): void {
    this.addDomainEvent(
      new CollectionDeleted({ eventId, aggregateId: this.id, occurredAt }, { slug: this.props.slug.value }),
    );
  }

  get name(): string {
    return this.props.name;
  }

  get slug(): Slug {
    return this.props.slug;
  }

  get status(): PublishState {
    return this.props.status;
  }

  get products(): readonly ProductRef[] {
    return this.props.products;
  }
}
