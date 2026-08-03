import { AggregateRoot, BusinessRuleError, type Money, type UniqueEntityId } from "@platform/domain";
import { ProductArchived } from "./events/product-archived.event";
import { ProductCategorized } from "./events/product-categorized.event";
import { ProductCreated } from "./events/product-created.event";
import { ProductDeleted } from "./events/product-deleted.event";
import { ProductPublished } from "./events/product-published.event";
import { ProductUnpublished } from "./events/product-unpublished.event";
import { ProductUpdated } from "./events/product-updated.event";
import { ProductMediaAttached } from "./events/product-media-attached.event";
import { ProductMediaDetached } from "./events/product-media-detached.event";
import { ProductMediaReordered } from "./events/product-media-reordered.event";
import { ProductVariantAdded } from "./events/product-variant-added.event";
import { ProductVariantRemoved } from "./events/product-variant-removed.event";
import { ProductVariantUpdated } from "./events/product-variant-updated.event";
import type { BrandRef } from "./value-objects/brand-ref";
import type { CategoryRef } from "./value-objects/category-ref";
import type { MediaRef } from "./value-objects/media-ref";
import type { ProductOption } from "./value-objects/product-option";
import { PublishState } from "./value-objects/publish-state";
import { Seo } from "./value-objects/seo";
import type { Sku } from "./value-objects/sku";
import type { Slug } from "./value-objects/slug";
import { Variant } from "./variant";
import type { VariantSelection } from "./value-objects/variant-selection";

interface ProductProps {
  readonly sku: Sku;
  name: string;
  slug: Slug;
  status: PublishState;
  scheduledAt?: Date;
  brand?: BrandRef;
  categories: CategoryRef[];
  options: ProductOption[];
  seo: Seo;
  variants: Variant[];
  media: MediaRef[];
}

export interface NewProduct {
  readonly sku: Sku;
  readonly name: string;
  readonly slug: Slug;
  readonly variants: readonly Variant[];
  readonly media?: readonly MediaRef[];
  readonly options?: readonly ProductOption[];
  readonly seo?: Seo;
  readonly brand?: BrandRef;
  readonly categories?: readonly CategoryRef[];
}

/**
 * Catalog product aggregate. Created as a draft and moved through the publishing workflow
 * (draft → scheduled/published → archived). Owns its variants + options (the variant matrix),
 * SEO, brand ref and category refs; references brand/category/media by bare id only (ADR-0001).
 */
export class Product extends AggregateRoot<ProductProps> {
  static create(id: UniqueEntityId, props: NewProduct, eventId: string, occurredAt: Date): Product {
    if (props.variants.length === 0) {
      throw new BusinessRuleError("A product must have at least one variant");
    }
    const options = [...(props.options ?? [])];
    assertOptionNamesUnique(options);
    for (const variant of props.variants) {
      assertSelectionConsistent(variant, options);
    }
    assertVariantsDistinct(props.variants);
    const product = new Product(
      {
        sku: props.sku,
        name: props.name,
        slug: props.slug,
        status: PublishState.draft(),
        brand: props.brand,
        categories: [...(props.categories ?? [])],
        options,
        seo: props.seo ?? Seo.empty(),
        variants: [...props.variants],
        media: [...(props.media ?? [])],
      },
      id,
    );
    product.addDomainEvent(
      new ProductCreated({ eventId, aggregateId: id, occurredAt }, {
        sku: props.sku.value,
        name: props.name,
        slug: props.slug.value,
      }),
    );
    return product;
  }

  /**
   * Rebuilds a persisted product exactly as stored - no domain events raised, persisted `version`
   * carried for optimistic locking (ADR-0003, G-12). The Sprint-1 fields are trailing + optional so
   * existing reconstitution call sites remain valid until the persistence mappers are extended.
   */
  static reconstitute(
    id: UniqueEntityId,
    sku: Sku,
    name: string,
    slug: Slug,
    status: PublishState,
    variants: readonly Variant[],
    media: readonly MediaRef[],
    version: number,
    options: readonly ProductOption[] = [],
    seo: Seo = Seo.empty(),
    brand?: BrandRef,
    categories: readonly CategoryRef[] = [],
    scheduledAt?: Date,
  ): Product {
    return new Product(
      {
        sku,
        name,
        slug,
        status,
        scheduledAt,
        brand,
        categories: [...categories],
        options: [...options],
        seo,
        variants: [...variants],
        media: [...media],
      },
      id,
      version,
    );
  }

  // ---- content ----

  update(name: string, slug: Slug, eventId: string, occurredAt: Date): void {
    this.props.name = name;
    this.props.slug = slug;
    this.addDomainEvent(
      new ProductUpdated({ eventId, aggregateId: this.id, occurredAt }, { name, slug: slug.value }),
    );
  }

  setSeo(seo: Seo): void {
    this.props.seo = seo;
  }

  setBrand(brand: BrandRef | undefined): void {
    this.props.brand = brand;
  }

  assignCategories(categories: readonly CategoryRef[], eventId: string, occurredAt: Date): void {
    this.props.categories = dedupeRefs(categories);
    this.addDomainEvent(
      new ProductCategorized({ eventId, aggregateId: this.id, occurredAt }, {
        sku: this.props.sku.value,
        categoryIds: this.props.categories.map((c) => c.value),
      }),
    );
  }

  /** Options may only be (re)declared while draft; existing variants must stay consistent. */
  setOptions(options: readonly ProductOption[]): void {
    if (!this.props.status.isDraft) {
      throw new BusinessRuleError("Product options can only change while the product is a draft");
    }
    const next = [...options];
    assertOptionNamesUnique(next);
    for (const variant of this.props.variants) {
      assertSelectionConsistent(variant, next);
    }
    this.props.options = next;
  }

  // ---- media gallery ----

  /**
   * Attaches a media asset to the product's gallery. An asset may appear at most once (idempotency
   * guard). Media are bare refs into the Media context — Catalog owns only the *association* and its
   * display order, never the asset. Emits `product.media_attached`.
   */
  attachMedia(ref: MediaRef, eventId: string, occurredAt: Date): void {
    if (this.props.media.some((m) => m.assetId === ref.assetId)) {
      throw new BusinessRuleError(`Media "${ref.assetId}" is already attached to this product`);
    }
    this.props.media.push(ref);
    this.addDomainEvent(
      new ProductMediaAttached({ eventId, aggregateId: this.id, occurredAt }, {
        sku: this.props.sku.value,
        assetId: ref.assetId,
      }),
    );
  }

  /** Detaches a media asset from the gallery. Emits `product.media_detached`. */
  detachMedia(assetId: string, eventId: string, occurredAt: Date): void {
    const index = this.props.media.findIndex((m) => m.assetId === assetId);
    if (index === -1) {
      throw new BusinessRuleError(`Media "${assetId}" is not attached to this product`);
    }
    this.props.media.splice(index, 1);
    this.addDomainEvent(
      new ProductMediaDetached({ eventId, aggregateId: this.id, occurredAt }, {
        sku: this.props.sku.value,
        assetId,
      }),
    );
  }

  /**
   * Reorders the gallery to `orderedAssetIds`, which must be an exact permutation of the currently
   * attached media (no additions/removals — use attach/detach for that). Emits `product.media_reordered`.
   */
  reorderMedia(orderedAssetIds: readonly string[], eventId: string, occurredAt: Date): void {
    const current = this.props.media;
    if (orderedAssetIds.length !== current.length) {
      throw new BusinessRuleError("Reorder must list exactly the product's current media");
    }
    const byId = new Map(current.map((m) => [m.assetId, m]));
    const next: MediaRef[] = [];
    for (const assetId of orderedAssetIds) {
      const ref = byId.get(assetId);
      if (ref === undefined || next.includes(ref)) {
        throw new BusinessRuleError(`Reorder references an unknown or duplicate media "${assetId}"`);
      }
      next.push(ref);
    }
    this.props.media = next;
    this.addDomainEvent(
      new ProductMediaReordered({ eventId, aggregateId: this.id, occurredAt }, {
        sku: this.props.sku.value,
        mediaRefs: next.map((m) => m.assetId),
      }),
    );
  }

  // ---- variant matrix ----

  addVariant(variant: Variant, eventId: string, occurredAt: Date): void {
    assertSelectionConsistent(variant, this.props.options);
    if (this.props.variants.some((v) => v.sku.value === variant.sku.value)) {
      throw new BusinessRuleError(`Variant SKU "${variant.sku.value}" already exists on this product`);
    }
    if (this.props.variants.some((v) => v.selection.key() === variant.selection.key())) {
      throw new BusinessRuleError("A variant with this option selection already exists");
    }
    this.props.variants.push(variant);
    this.addDomainEvent(
      new ProductVariantAdded({ eventId, aggregateId: this.id, occurredAt }, {
        sku: this.props.sku.value,
        variantId: variant.id.toString(),
        variantSku: variant.sku.value,
      }),
    );
  }

  /**
   * Updates an existing variant's price and/or option selection in place (identity/id unchanged).
   * Re-validates the same invariants as `addVariant` (selection consistency, sku/selection
   * uniqueness) excluding the variant being updated itself.
   */
  updateVariant(
    variantId: string,
    changes: { readonly price?: Money; readonly selection?: VariantSelection },
    eventId: string,
    occurredAt: Date,
  ): void {
    const index = this.props.variants.findIndex((v) => v.id.toString() === variantId);
    if (index === -1) {
      throw new BusinessRuleError(`Variant "${variantId}" is not part of this product`);
    }
    const current = this.props.variants[index] as Variant;
    const updated = Variant.create(
      current.id,
      current.sku,
      changes.price ?? current.price,
      changes.selection ?? current.selection,
    );
    assertSelectionConsistent(updated, this.props.options);
    const others = this.props.variants.filter((_, i) => i !== index);
    if (others.some((v) => v.selection.key() === updated.selection.key())) {
      throw new BusinessRuleError("A variant with this option selection already exists");
    }
    this.props.variants[index] = updated;
    this.addDomainEvent(
      new ProductVariantUpdated({ eventId, aggregateId: this.id, occurredAt }, {
        sku: this.props.sku.value,
        variantId,
        variantSku: updated.sku.value,
      }),
    );
  }

  removeVariant(variantId: string, eventId: string, occurredAt: Date): void {
    if (this.props.variants.length <= 1) {
      throw new BusinessRuleError("A product must keep at least one variant");
    }
    const index = this.props.variants.findIndex((v) => v.id.toString() === variantId);
    if (index === -1) {
      throw new BusinessRuleError(`Variant "${variantId}" is not part of this product`);
    }
    this.props.variants.splice(index, 1);
    this.addDomainEvent(
      new ProductVariantRemoved({ eventId, aggregateId: this.id, occurredAt }, {
        sku: this.props.sku.value,
        variantId,
      }),
    );
  }

  // ---- publishing workflow ----

  publish(eventId: string, occurredAt: Date): void {
    if (this.props.status.isPublished) {
      throw new BusinessRuleError("Product is already published");
    }
    if (this.props.status.isArchived) {
      throw new BusinessRuleError("An archived product cannot be published");
    }
    this.assertPublishable();
    this.props.status = PublishState.published();
    this.props.scheduledAt = undefined;
    this.addDomainEvent(
      new ProductPublished(
        { eventId, aggregateId: this.id, occurredAt },
        { sku: this.props.sku.value, name: this.props.name, slug: this.props.slug.value },
      ),
    );
  }

  schedulePublish(at: Date, now: Date): void {
    if (!this.props.status.isDraft) {
      throw new BusinessRuleError("Only a draft product can be scheduled");
    }
    if (at.getTime() <= now.getTime()) {
      throw new BusinessRuleError("Scheduled publish time must be in the future");
    }
    this.assertPublishable();
    this.props.status = PublishState.scheduled();
    this.props.scheduledAt = at;
  }

  unpublish(eventId: string, occurredAt: Date): void {
    if (!this.props.status.isPublished && !this.props.status.isScheduled) {
      throw new BusinessRuleError("Only a published or scheduled product can be unpublished");
    }
    this.props.status = PublishState.draft();
    this.props.scheduledAt = undefined;
    this.addDomainEvent(
      new ProductUnpublished({ eventId, aggregateId: this.id, occurredAt }, {
        sku: this.props.sku.value,
        slug: this.props.slug.value,
      }),
    );
  }

  archive(eventId: string, occurredAt: Date): void {
    if (this.props.status.isArchived) {
      throw new BusinessRuleError("Product is already archived");
    }
    this.props.status = PublishState.archived();
    this.props.scheduledAt = undefined;
    this.addDomainEvent(
      new ProductArchived({ eventId, aggregateId: this.id, occurredAt }, {
        sku: this.props.sku.value,
        slug: this.props.slug.value,
      }),
    );
  }

  /** Marks the product deleted (soft-delete is a persistence concern; this only raises the event). */
  delete(eventId: string, occurredAt: Date): void {
    this.addDomainEvent(
      new ProductDeleted({ eventId, aggregateId: this.id, occurredAt }, {
        sku: this.props.sku.value,
        slug: this.props.slug.value,
      }),
    );
  }

  private assertPublishable(): void {
    if (this.props.variants.length === 0) {
      throw new BusinessRuleError("A product needs at least one variant to publish");
    }
  }

  // ---- reads ----

  get sku(): Sku {
    return this.props.sku;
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

  get scheduledAt(): Date | undefined {
    return this.props.scheduledAt;
  }

  get brand(): BrandRef | undefined {
    return this.props.brand;
  }

  get categories(): readonly CategoryRef[] {
    return this.props.categories;
  }

  get options(): readonly ProductOption[] {
    return this.props.options;
  }

  get seo(): Seo {
    return this.props.seo;
  }

  get variants(): readonly Variant[] {
    return this.props.variants;
  }

  get media(): readonly MediaRef[] {
    return this.props.media;
  }
}

function assertOptionNamesUnique(options: readonly ProductOption[]): void {
  const names = options.map((o) => o.name.toLowerCase());
  if (new Set(names).size !== names.length) {
    throw new BusinessRuleError("Product option names must be unique");
  }
}

function assertVariantsDistinct(variants: readonly Variant[]): void {
  const skus = variants.map((v) => v.sku.value);
  if (new Set(skus).size !== skus.length) {
    throw new BusinessRuleError("Variant SKUs must be unique within a product");
  }
  const selections = variants.map((v) => v.selection.key());
  if (new Set(selections).size !== selections.length) {
    throw new BusinessRuleError("Variant option selections must be unique within a product");
  }
}

/** A variant's selection must pin exactly one allowed value per declared option (and no others). */
function assertSelectionConsistent(variant: Variant, options: readonly ProductOption[]): void {
  const selection = variant.selection;
  if (options.length === 0) {
    if (!selection.isEmpty) {
      throw new BusinessRuleError("Variant has options but the product declares none");
    }
    return;
  }
  if (selection.pairs.length !== options.length) {
    throw new BusinessRuleError("Variant must select exactly one value for every product option");
  }
  for (const option of options) {
    const chosen = selection.valueFor(option.name);
    if (chosen === undefined) {
      throw new BusinessRuleError(`Variant is missing a value for option "${option.name}"`);
    }
    if (!option.allows(chosen)) {
      throw new BusinessRuleError(`"${chosen}" is not an allowed value for option "${option.name}"`);
    }
  }
}

function dedupeRefs(categories: readonly CategoryRef[]): CategoryRef[] {
  const seen = new Set<string>();
  const out: CategoryRef[] = [];
  for (const category of categories) {
    if (!seen.has(category.value)) {
      seen.add(category.value);
      out.push(category);
    }
  }
  return out;
}
