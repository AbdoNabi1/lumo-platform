import type { Clock, IdGenerator } from "@platform/contracts";
import type { EventSerializer } from "@platform/domain-events";
import { PrismaOutboxStore, PrismaUnitOfWork, type Database } from "@platform/db";
import {
  InMemoryEventBus,
  InMemoryEventPublisher,
  InMemoryOutboxStore,
  OutboxRelay,
  OutboxWriter,
  rootEventContext,
  type Subscriber,
} from "@platform/messaging";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { AddProductToCollection } from "./application/add-product-to-collection.use-case";
import { AddVariant } from "./application/add-variant.use-case";
import { ArchiveProduct } from "./application/archive-product.use-case";
import { AssignCategories } from "./application/assign-categories.use-case";
import { AttachMedia } from "./application/attach-media.use-case";
import { CreateBrand } from "./application/create-brand.use-case";
import { CreateCollection } from "./application/create-collection.use-case";
import { DeleteBrand } from "./application/delete-brand.use-case";
import { DeleteCategory } from "./application/delete-category.use-case";
import { DeleteCollection } from "./application/delete-collection.use-case";
import { DeleteProduct } from "./application/delete-product.use-case";
import { DetachMedia } from "./application/detach-media.use-case";
import { ListCategories } from "./application/list-categories.use-case";
import { ListCollections } from "./application/list-collections.use-case";
import { ListProducts } from "./application/list-products.use-case";
import { GetProduct } from "./application/get-product.use-case";
import { MoveProductBetweenCollections } from "./application/move-product-between-collections.use-case";
import { PublishCollection } from "./application/publish-collection.use-case";
import { ReorderMedia } from "./application/reorder-media.use-case";
import { CreateCategory } from "./application/create-category.use-case";
import { CreateProduct } from "./application/create-product.use-case";
import { MoveCategory } from "./application/move-category.use-case";
import { PublishProduct } from "./application/publish-product.use-case";
import { RemoveProductFromCollection } from "./application/remove-product-from-collection.use-case";
import { RemoveVariant } from "./application/remove-variant.use-case";
import { RenameCollection } from "./application/rename-collection.use-case";
import { ReorderCollectionProducts } from "./application/reorder-collection-products.use-case";
import { SchedulePublishProduct } from "./application/schedule-publish-product.use-case";
import { SetProductBrand } from "./application/set-product-brand.use-case";
import { SetProductOptions } from "./application/set-product-options.use-case";
import { SetProductSeo } from "./application/set-product-seo.use-case";
import { UnpublishCollection } from "./application/unpublish-collection.use-case";
import { UnpublishProduct } from "./application/unpublish-product.use-case";
import { UpdateBrand } from "./application/update-brand.use-case";
import { UpdateProduct } from "./application/update-product.use-case";
import { UpdateVariant } from "./application/update-variant.use-case";
import type { BrandRepository } from "./domain/brand-repository";
import type { CategoryRepository } from "./domain/category-repository";
import type { CollectionRepository } from "./domain/collection-repository";
import type { ProductRepository } from "./domain/product-repository";
import { CatalogEventTranslator } from "./infrastructure/catalog-event-translator";
import { InMemoryBrandRepository } from "./infrastructure/in-memory-brand-repository";
import { InMemoryCategoryRepository } from "./infrastructure/in-memory-category-repository";
import { InMemoryCollectionRepository } from "./infrastructure/in-memory-collection-repository";
import { InMemoryProductRepository } from "./infrastructure/in-memory-product-repository";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import {
  PrismaBrandRepository,
  PrismaCategoryRepository,
  PrismaCollectionRepository,
  PrismaProductRepository,
} from "./infrastructure/prisma-catalog-repositories";
import { BrandController } from "./interfaces/brand.controller";
import { CategoryController } from "./interfaces/category.controller";
import { CollectionController } from "./interfaces/collection.controller";
import { ProductController } from "./interfaces/product.controller";

export interface CatalogWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Phase 6B / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredCatalog {
  readonly products: ProductController;
  readonly brands: BrandController;
  readonly categories: CategoryController;
  readonly collections: CollectionController;
  /**
   * The typed, machine-consumable read surface for OTHER contexts (e.g. the purchase saga) — see
   * `WiredPromotions.queries`'s doc comment (`@platform/promotions`) for why this is separate from
   * `products`.
   */
  readonly queries: { readonly getProduct: GetProduct };
  /** Drains the outbox once (relay → publisher → subscribers); returns the number published. */
  readonly drainOutbox: () => Promise<number>;
  /** Integration-event types delivered so far (for demonstration/tests). */
  readonly deliveredEventTypes: readonly string[];
}

interface Repos {
  readonly products: ProductRepository;
  readonly brands: BrandRepository;
  readonly categories: CategoryRepository;
  readonly collections: CollectionRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
}

interface Controllers {
  readonly products: ProductController;
  readonly brands: BrandController;
  readonly categories: CategoryController;
  readonly collections: CollectionController;
}

/** Builds the interface controllers from a persistence slice — shared by the Prisma + in-memory paths. */
function buildControllers(repos: Repos, idGenerator: IdGenerator, clock: Clock): Controllers {
  const { products, brands, categories, collections, unitOfWork } = repos;
  const withIdClock = { unitOfWork, idGenerator, clock };

  const productController = new ProductController({
    createProduct: new CreateProduct({ products, ...withIdClock }),
    updateProduct: new UpdateProduct({ products, ...withIdClock }),
    deleteProduct: new DeleteProduct({ products, ...withIdClock }),
    publishProduct: new PublishProduct({ products, ...withIdClock }),
    schedulePublishProduct: new SchedulePublishProduct({ products, ...withIdClock }),
    unpublishProduct: new UnpublishProduct({ products, ...withIdClock }),
    archiveProduct: new ArchiveProduct({ products, ...withIdClock }),
    addVariant: new AddVariant({ products, ...withIdClock }),
    updateVariant: new UpdateVariant({ products, ...withIdClock }),
    removeVariant: new RemoveVariant({ products, ...withIdClock }),
    setProductOptions: new SetProductOptions({ products, unitOfWork }),
    setProductSeo: new SetProductSeo({ products, unitOfWork }),
    setProductBrand: new SetProductBrand({ products, brands, unitOfWork }),
    assignCategories: new AssignCategories({ products, categories, ...withIdClock }),
    attachMedia: new AttachMedia({ products, ...withIdClock }),
    detachMedia: new DetachMedia({ products, ...withIdClock }),
    reorderMedia: new ReorderMedia({ products, ...withIdClock }),
    listProducts: new ListProducts({ products }),
  });

  const brandController = new BrandController({
    createBrand: new CreateBrand({ brands, ...withIdClock }),
    updateBrand: new UpdateBrand({ brands, ...withIdClock }),
    deleteBrand: new DeleteBrand({ brands, ...withIdClock }),
  });

  const categoryController = new CategoryController({
    createCategory: new CreateCategory({ categories, ...withIdClock }),
    moveCategory: new MoveCategory({ categories, ...withIdClock }),
    deleteCategory: new DeleteCategory({ categories, ...withIdClock }),
    listCategories: new ListCategories({ categories }),
  });

  const collectionController = new CollectionController({
    createCollection: new CreateCollection({ collections, ...withIdClock }),
    renameCollection: new RenameCollection({ collections, ...withIdClock }),
    deleteCollection: new DeleteCollection({ collections, ...withIdClock }),
    publishCollection: new PublishCollection({ collections, ...withIdClock }),
    unpublishCollection: new UnpublishCollection({ collections, ...withIdClock }),
    addProductToCollection: new AddProductToCollection({ collections, products, ...withIdClock }),
    removeProductFromCollection: new RemoveProductFromCollection({ collections, ...withIdClock }),
    reorderCollectionProducts: new ReorderCollectionProducts({ collections, ...withIdClock }),
    moveProductBetweenCollections: new MoveProductBetweenCollections({ collections, ...withIdClock }),
    listCollections: new ListCollections({ collections }),
  });

  return {
    products: productController,
    brands: brandController,
    categories: categoryController,
    collections: collectionController,
  };
}

const PUBLISHED_EVENT_TYPES = [
  "catalog.product.created.v1",
  "catalog.product.published.v1",
  "catalog.product.updated.v1",
  "catalog.product.unpublished.v1",
  "catalog.product.archived.v1",
  "catalog.product.deleted.v1",
  "catalog.product.variant_added.v1",
  "catalog.product.variant_updated.v1",
  "catalog.product.variant_removed.v1",
  "catalog.product.categorized.v1",
  "catalog.product.media_attached.v1",
  "catalog.product.media_detached.v1",
  "catalog.product.media_reordered.v1",
  "catalog.brand.created.v1",
  "catalog.brand.updated.v1",
  "catalog.brand.deleted.v1",
  "catalog.category.created.v1",
  "catalog.category.moved.v1",
  "catalog.category.deleted.v1",
  "catalog.collection.created.v1",
  "catalog.collection.renamed.v1",
  "catalog.collection.deleted.v1",
  "catalog.collection.published.v1",
  "catalog.collection.unpublished.v1",
  "catalog.collection.product_added.v1",
  "catalog.collection.product_removed.v1",
  "catalog.collection.products_reordered.v1",
] as const;

/**
 * Composition root for the Catalog context — wires domain → application → repositories + unit of
 * work → outbox. With `prisma` present it builds the production slice (Prisma repos + tx-scoped
 * outbox streamed by Debezium); otherwise an in-memory slice with a local relay/drain that proves
 * the flow in-process. Serializer/id/clock are injected.
 */
export function wireCatalog(deps: CatalogWiringDeps): WiredCatalog {
  // Production path (Phase 6B / G-39): Prisma repositories + unit of work + tx-scoped outbox.
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) {
      throw new Error("wireCatalog: tenantId is required when prisma is provided (ADR-0008).");
    }
    const outbox = new OutboxWriter({
      store: new PrismaOutboxStore(deps.prisma),
      translator: new CatalogEventTranslator(),
      serializer: deps.serializer,
      clock: deps.clock,
      producer: "catalog",
    });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const repos: Repos = {
      products: new PrismaProductRepository({ prisma: deps.prisma, outbox, context, tenantId }),
      brands: new PrismaBrandRepository({ prisma: deps.prisma, outbox, context, tenantId }),
      categories: new PrismaCategoryRepository({ prisma: deps.prisma, outbox, context, tenantId }),
      collections: new PrismaCollectionRepository({ prisma: deps.prisma, outbox, context, tenantId }),
      unitOfWork: new PrismaUnitOfWork(deps.prisma),
    };
    const controllers = buildControllers(repos, deps.idGenerator, deps.clock);
    return {
      products: controllers.products,
      brands: controllers.brands,
      categories: controllers.categories,
      collections: controllers.collections,
      queries: { getProduct: new GetProduct({ products: repos.products }) },
      drainOutbox: async () => 0,
      deliveredEventTypes: [],
    };
  }

  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new CatalogEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "catalog",
  });
  const context = rootEventContext(deps.idGenerator);

  const repos: Repos = {
    products: new InMemoryProductRepository({ outbox: outboxWriter, context }),
    brands: new InMemoryBrandRepository({ outbox: outboxWriter, context }),
    categories: new InMemoryCategoryRepository({ outbox: outboxWriter, context }),
    collections: new InMemoryCollectionRepository({ outbox: outboxWriter, context }),
    unitOfWork: new InMemoryUnitOfWork(),
  };
  const controllers = buildControllers(repos, deps.idGenerator, deps.clock);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of PUBLISHED_EVENT_TYPES) {
    bus.subscribe(type, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    products: controllers.products,
    brands: controllers.brands,
    categories: controllers.categories,
    collections: controllers.collections,
    queries: { getProduct: new GetProduct({ products: repos.products }) },
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
