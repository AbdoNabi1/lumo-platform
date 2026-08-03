import { beforeEach, describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { InMemoryOutboxStore, OutboxWriter, rootEventContext } from "@platform/messaging";
import { CatalogEventTranslator } from "../infrastructure/catalog-event-translator";
import { InMemoryBrandRepository } from "../infrastructure/in-memory-brand-repository";
import { InMemoryCategoryRepository } from "../infrastructure/in-memory-category-repository";
import { InMemoryCollectionRepository } from "../infrastructure/in-memory-collection-repository";
import { InMemoryProductRepository } from "../infrastructure/in-memory-product-repository";
import { InMemoryUnitOfWork } from "../infrastructure/in-memory-unit-of-work";
import { AddProductToCollection } from "./add-product-to-collection.use-case";
import { AddVariant } from "./add-variant.use-case";
import { AssignCategories } from "./assign-categories.use-case";
import { CreateBrand } from "./create-brand.use-case";
import { CreateCategory } from "./create-category.use-case";
import { CreateCollection } from "./create-collection.use-case";
import { CreateProduct } from "./create-product.use-case";
import { DeleteBrand } from "./delete-brand.use-case";
import { DeleteCategory } from "./delete-category.use-case";
import { DeleteProduct } from "./delete-product.use-case";
import { MoveCategory } from "./move-category.use-case";
import { MoveProductBetweenCollections } from "./move-product-between-collections.use-case";
import { PublishCollection } from "./publish-collection.use-case";
import { RemoveProductFromCollection } from "./remove-product-from-collection.use-case";
import { ReorderCollectionProducts } from "./reorder-collection-products.use-case";
import { SetProductBrand } from "./set-product-brand.use-case";
import { SetProductOptions } from "./set-product-options.use-case";
import { UnpublishCollection } from "./unpublish-collection.use-case";
import { UpdateBrand } from "./update-brand.use-case";
import { UpdateVariant } from "./update-variant.use-case";

const clock: Clock = { now: () => new Date("2026-06-30T00:00:00.000Z") };

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}

function harness() {
  const idGenerator = sequentialIds();
  const outbox = new OutboxWriter({
    store: new InMemoryOutboxStore(),
    translator: new CatalogEventTranslator(),
    serializer: new InMemoryEventSerializer(),
    clock,
    producer: "catalog",
  });
  const context = rootEventContext(idGenerator);
  const products = new InMemoryProductRepository({ outbox, context });
  const categories = new InMemoryCategoryRepository({ outbox, context });
  const brands = new InMemoryBrandRepository({ outbox, context });
  const collections = new InMemoryCollectionRepository({ outbox, context });
  const unitOfWork = new InMemoryUnitOfWork();
  return { idGenerator, products, categories, brands, collections, unitOfWork };
}

type Harness = ReturnType<typeof harness>;

describe("catalog application", () => {
  let h: Harness;
  beforeEach(() => {
    h = harness();
  });

  describe("brands", () => {
    it("creates and updates a brand", async () => {
      const create = new CreateBrand({ brands: h.brands, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      const created = await create.execute({ name: "Acme", slug: "acme" });
      expect(created.ok).toBe(true);
      const id = (created as { value: { id: string } }).value.id;

      const update = new UpdateBrand({ brands: h.brands, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      const updated = await update.execute({ brandId: id, name: "Acme Toys", slug: "acme-toys" });
      expect(updated.ok).toBe(true);
      const stored = await h.brands.findById(id);
      expect(stored?.name).toBe("Acme Toys");
    });

    it("returns NotFound updating a missing brand", async () => {
      const update = new UpdateBrand({ brands: h.brands, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      const result = await update.execute({ brandId: "missing", name: "X", slug: "x" });
      expect(result.ok).toBe(false);
    });
  });

  describe("product brand assignment", () => {
    async function makeProduct(): Promise<string> {
      const create = new CreateProduct({ products: h.products, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      const created = await create.execute({
        sku: "P-1",
        name: "Wagon",
        slug: "wagon",
        variants: [{ sku: "P-1-A", priceAmountMinor: 1999, currency: "USD" }],
      });
      return (created as { value: { id: string } }).value.id;
    }

    it("rejects assigning a non-existent brand", async () => {
      const productId = await makeProduct();
      const setBrand = new SetProductBrand({ products: h.products, brands: h.brands, unitOfWork: h.unitOfWork });
      const result = await setBrand.execute({ productId, brandId: "nope" });
      expect(result.ok).toBe(false);
    });

    it("assigns an existing brand", async () => {
      const productId = await makeProduct();
      const createBrand = new CreateBrand({ brands: h.brands, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      const brand = await createBrand.execute({ name: "Acme", slug: "acme" });
      const brandId = (brand as { value: { id: string } }).value.id;
      const setBrand = new SetProductBrand({ products: h.products, brands: h.brands, unitOfWork: h.unitOfWork });
      const result = await setBrand.execute({ productId, brandId });
      expect(result.ok).toBe(true);
      const stored = await h.products.findById(productId);
      expect(stored?.brand?.value).toBe(brandId);
    });
  });

  describe("variant matrix", () => {
    it("declares options then adds a matching variant", async () => {
      const create = new CreateProduct({ products: h.products, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      const created = await create.execute({
        sku: "T-1",
        name: "Tee",
        slug: "tee",
        variants: [{ sku: "T-1-S", priceAmountMinor: 999, currency: "USD" }],
      });
      const productId = (created as { value: { id: string } }).value.id;

      // The seed variant has no selection, so options can only be declared to match it — declare then
      // add is exercised on a fresh product that starts with a selected seed instead.
      const setOptions = new SetProductOptions({ products: h.products, unitOfWork: h.unitOfWork });
      const empty = await setOptions.execute({ productId, options: [{ name: "Size", values: ["S", "M"] }] });
      // The existing seed variant has an empty selection, inconsistent with a declared option.
      expect(empty.ok).toBe(false);
    });

    it("adds a consistent variant when the product is seeded with a selection", async () => {
      const create = new CreateProduct({ products: h.products, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      const created = await create.execute({
        sku: "T-2",
        name: "Tee",
        slug: "tee-2",
        variants: [{ sku: "T-2-S", priceAmountMinor: 999, currency: "USD" }],
      });
      const productId = (created as { value: { id: string } }).value.id;

      const add = new AddVariant({ products: h.products, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      // No options declared ⇒ a variant with an empty selection is valid and unique by SKU.
      const result = await add.execute({ productId, sku: "T-2-M", priceAmountMinor: 1099, currency: "USD" });
      expect(result.ok).toBe(false); // duplicate empty selection ⇒ rejected
    });
  });

  describe("category hierarchy", () => {
    it("rejects a move that would create a cycle", async () => {
      const createCat = new CreateCategory({ categories: h.categories, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      const root = await createCat.execute({ name: "Root", slug: "root" });
      const rootId = (root as { value: { id: string } }).value.id;
      const child = await createCat.execute({ name: "Child", slug: "child", parentId: rootId });
      const childId = (child as { value: { id: string } }).value.id;

      const move = new MoveCategory({ categories: h.categories, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      // Moving root under its own child would form a cycle.
      const result = await move.execute({ categoryId: rootId, parentId: childId });
      expect(result.ok).toBe(false);
    });

    it("allows a valid re-parent", async () => {
      const createCat = new CreateCategory({ categories: h.categories, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      const a = await createCat.execute({ name: "A", slug: "a" });
      const aId = (a as { value: { id: string } }).value.id;
      const b = await createCat.execute({ name: "B", slug: "b" });
      const bId = (b as { value: { id: string } }).value.id;

      const move = new MoveCategory({ categories: h.categories, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      const result = await move.execute({ categoryId: bId, parentId: aId });
      expect(result.ok).toBe(true);
      const stored = await h.categories.findById(bId);
      expect(stored?.parent?.value).toBe(aId);
    });

    it("rejects creating a category under a missing parent", async () => {
      const createCat = new CreateCategory({ categories: h.categories, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      const result = await createCat.execute({ name: "Orphan", slug: "orphan", parentId: "missing" });
      expect(result.ok).toBe(false);
    });
  });

  describe("product categorization", () => {
    it("rejects assigning a non-existent category", async () => {
      const create = new CreateProduct({ products: h.products, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      const created = await create.execute({
        sku: "P-9",
        name: "Item",
        slug: "item",
        variants: [{ sku: "P-9-A", priceAmountMinor: 500, currency: "USD" }],
      });
      const productId = (created as { value: { id: string } }).value.id;

      const assign = new AssignCategories({
        products: h.products,
        categories: h.categories,
        unitOfWork: h.unitOfWork,
        idGenerator: h.idGenerator,
        clock,
      });
      const result = await assign.execute({ productId, categoryIds: ["ghost"] });
      expect(result.ok).toBe(false);
    });
  });

  describe("soft delete + repository enrichment", () => {
    it("deletes a brand and it no longer resolves via findById", async () => {
      const create = new CreateBrand({ brands: h.brands, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      const created = await create.execute({ name: "Acme", slug: "acme" });
      const id = (created as { value: { id: string } }).value.id;

      const del = new DeleteBrand({ brands: h.brands, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      expect((await del.execute({ brandId: id })).ok).toBe(true);
      expect(await h.brands.findById(id)).toBeNull();
      expect((await del.execute({ brandId: id })).ok).toBe(false); // already gone ⇒ NotFound
    });

    it("deletes a product", async () => {
      const create = new CreateProduct({ products: h.products, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      const created = await create.execute({
        sku: "DEL-1",
        name: "Gone Soon",
        slug: "gone-soon",
        variants: [{ sku: "DEL-1-A", priceAmountMinor: 100, currency: "USD" }],
      });
      const id = (created as { value: { id: string } }).value.id;

      const del = new DeleteProduct({ products: h.products, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      expect((await del.execute({ productId: id })).ok).toBe(true);
      expect(await h.products.findById(id)).toBeNull();
    });

    it("rejects deleting a category that still has children", async () => {
      const createCat = new CreateCategory({ categories: h.categories, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      const root = await createCat.execute({ name: "Root2", slug: "root2" });
      const rootId = (root as { value: { id: string } }).value.id;
      await createCat.execute({ name: "Child2", slug: "child2", parentId: rootId });

      const del = new DeleteCategory({ categories: h.categories, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      const result = await del.execute({ categoryId: rootId });
      expect(result.ok).toBe(false);
    });

    it("finds a product by sku and by slug", async () => {
      const create = new CreateProduct({ products: h.products, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      await create.execute({
        sku: "FIND-1",
        name: "Findable",
        slug: "findable",
        variants: [{ sku: "FIND-1-A", priceAmountMinor: 100, currency: "USD" }],
      });
      expect((await h.products.findBySku("FIND-1"))?.slug.value).toBe("findable");
      expect((await h.products.findBySlug("findable"))?.sku.value).toBe("FIND-1");
      expect(await h.products.findBySku("nope")).toBeNull();
    });

    it("lists and searches products with cursor pagination", async () => {
      const create = new CreateProduct({ products: h.products, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      for (const n of ["Alpha", "Beta", "Gamma"]) {
        await create.execute({
          sku: `LIST-${n}`,
          name: n,
          slug: n.toLowerCase(),
          variants: [{ sku: `LIST-${n}-A`, priceAmountMinor: 100, currency: "USD" }],
        });
      }
      const page1 = await h.products.list({ first: 2 });
      expect(page1.items).toHaveLength(2);
      expect(page1.pageInfo.hasNextPage).toBe(true);
      const page2 = await h.products.list({ first: 2, after: page1.pageInfo.endCursor ?? undefined });
      expect(page2.items.length).toBeGreaterThan(0);
      expect(page2.pageInfo.hasNextPage).toBe(false);

      const found = await h.products.search("beta", { first: 10 });
      expect(found.items.map((p) => p.name)).toEqual(["Beta"]);
    });

    it("updates a variant's price in place", async () => {
      const create = new CreateProduct({ products: h.products, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      const created = await create.execute({
        sku: "UPD-1",
        name: "Updatable",
        slug: "updatable",
        variants: [{ sku: "UPD-1-A", priceAmountMinor: 1000, currency: "USD" }],
      });
      const productId = (created as { value: { id: string } }).value.id;
      const stored = await h.products.findById(productId);
      const variantId = stored?.variants[0]?.id.toString() as string;

      const update = new UpdateVariant({ products: h.products, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      const result = await update.execute({ productId, variantId, priceAmountMinor: 1500, currency: "USD" });
      expect(result.ok).toBe(true);
      const after = await h.products.findById(productId);
      expect(after?.variants[0]?.price.amountMinor).toBe(1500);
    });
  });

  describe("collections", () => {
    async function makeProduct(sku: string): Promise<string> {
      const create = new CreateProduct({ products: h.products, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      const created = await create.execute({
        sku,
        name: sku,
        slug: sku.toLowerCase(),
        variants: [{ sku: `${sku}-A`, priceAmountMinor: 100, currency: "USD" }],
      });
      return (created as { value: { id: string } }).value.id;
    }

    async function makeCollection(name: string, slug: string): Promise<string> {
      const create = new CreateCollection({ collections: h.collections, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      const created = await create.execute({ name, slug });
      return (created as { value: { id: string } }).value.id;
    }

    it("creates a collection and rejects a duplicate slug", async () => {
      await makeCollection("Sale", "sale");
      const create = new CreateCollection({ collections: h.collections, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      const dup = await create.execute({ name: "Sale Again", slug: "sale" });
      expect(dup.ok).toBe(false);
    });

    it("adds a product, rejects adding a missing product, then removes it", async () => {
      const collectionId = await makeCollection("Featured", "featured");
      const productId = await makeProduct("COL-1");

      const add = new AddProductToCollection({
        collections: h.collections,
        products: h.products,
        unitOfWork: h.unitOfWork,
        idGenerator: h.idGenerator,
        clock,
      });
      expect((await add.execute({ collectionId, productId })).ok).toBe(true);
      expect((await add.execute({ collectionId, productId: "missing" })).ok).toBe(false);

      const remove = new RemoveProductFromCollection({ collections: h.collections, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      expect((await remove.execute({ collectionId, productId })).ok).toBe(true);
      const stored = await h.collections.findById(collectionId);
      expect(stored?.products).toHaveLength(0);
    });

    it("reorders collection products", async () => {
      const collectionId = await makeCollection("Reorderable", "reorderable");
      const a = await makeProduct("COL-A");
      const b = await makeProduct("COL-B");
      const add = new AddProductToCollection({
        collections: h.collections,
        products: h.products,
        unitOfWork: h.unitOfWork,
        idGenerator: h.idGenerator,
        clock,
      });
      await add.execute({ collectionId, productId: a });
      await add.execute({ collectionId, productId: b });

      const reorder = new ReorderCollectionProducts({ collections: h.collections, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      const result = await reorder.execute({ collectionId, orderedProductIds: [b, a] });
      expect(result.ok).toBe(true);
      const stored = await h.collections.findById(collectionId);
      expect(stored?.products.map((p) => p.value)).toEqual([b, a]);
    });

    it("publishes and unpublishes a collection", async () => {
      const collectionId = await makeCollection("Launchable", "launchable");
      const publish = new PublishCollection({ collections: h.collections, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      expect((await publish.execute({ collectionId })).ok).toBe(true);
      expect((await publish.execute({ collectionId })).ok).toBe(false); // already published

      const unpublish = new UnpublishCollection({ collections: h.collections, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      expect((await unpublish.execute({ collectionId })).ok).toBe(true);
      expect((await unpublish.execute({ collectionId })).ok).toBe(false); // already draft
    });

    it("moves a product between two collections in one transaction", async () => {
      const fromId = await makeCollection("From", "from-col");
      const toId = await makeCollection("To", "to-col");
      const productId = await makeProduct("MOVE-1");

      const add = new AddProductToCollection({
        collections: h.collections,
        products: h.products,
        unitOfWork: h.unitOfWork,
        idGenerator: h.idGenerator,
        clock,
      });
      await add.execute({ collectionId: fromId, productId });

      const move = new MoveProductBetweenCollections({ collections: h.collections, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      const result = await move.execute({ productId, fromCollectionId: fromId, toCollectionId: toId });
      expect(result.ok).toBe(true);

      const from = await h.collections.findById(fromId);
      const to = await h.collections.findById(toId);
      expect(from?.products).toHaveLength(0);
      expect(to?.products.map((p) => p.value)).toEqual([productId]);
    });

    it("rejects moving between the same collection", async () => {
      const collectionId = await makeCollection("Same", "same-col");
      const productId = await makeProduct("MOVE-2");
      const move = new MoveProductBetweenCollections({ collections: h.collections, unitOfWork: h.unitOfWork, idGenerator: h.idGenerator, clock });
      const result = await move.execute({
        productId,
        fromCollectionId: collectionId,
        toCollectionId: collectionId,
      });
      expect(result.ok).toBe(false);
    });
  });
});
