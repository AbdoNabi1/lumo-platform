import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { createPrismaClient, PrismaOutboxStore, PrismaUnitOfWork } from "@platform/db";
import { Money, ProductRef, UniqueEntityId } from "@platform/domain";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { OutboxWriter, rootEventContext } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import { Brand } from "../domain/brand";
import { Category } from "../domain/category";
import { Collection } from "../domain/collection";
import { Product } from "../domain/product";
import { BrandRef } from "../domain/value-objects/brand-ref";
import { CategoryRef } from "../domain/value-objects/category-ref";
import { ProductOption } from "../domain/value-objects/product-option";
import { Seo } from "../domain/value-objects/seo";
import { Sku } from "../domain/value-objects/sku";
import { Slug } from "../domain/value-objects/slug";
import { VariantSelection } from "../domain/value-objects/variant-selection";
import { Variant } from "../domain/variant";
import { CatalogEventTranslator } from "./catalog-event-translator";
import {
  PrismaBrandRepository,
  PrismaCategoryRepository,
  PrismaCollectionRepository,
  PrismaProductRepository,
} from "./prisma-catalog-repositories";

/**
 * Integration suite for the Sprint-1 catalog Prisma adapters (follows the Sprint-2.2 reference
 * pattern). Requires a real PostgreSQL with the init + `20260710000000_catalog_sprint1` migrations
 * applied:
 *
 *   DATABASE_URL_TEST=postgresql://lumo:lumo@localhost:5432/lumo_test pnpm --filter @platform/catalog test
 *
 * HONESTLY GATED: without `DATABASE_URL_TEST` the suite is skipped — never faked. This environment
 * has no database host (PROJECT_STATE), so first execution happens on the first Docker-capable
 * session, after the Sprint-1 migration is deployed.
 */
const databaseUrl = process.env["DATABASE_URL_TEST"];

function unwrap<T>(result: { ok: boolean; value?: T }): T {
  if (!result.ok || result.value === undefined) throw new Error("test setup: invalid VO");
  return result.value;
}

describe.runIf(Boolean(databaseUrl))("Prisma catalog repositories (integration)", () => {
  const clock: Clock = { now: () => new Date("2026-07-10T00:00:00.000Z") };
  const ids: IdGenerator = { generate: () => crypto.randomUUID() };
  const tenantId = "tenant-itest";

  function wire() {
    const prisma = createPrismaClient({
      url: databaseUrl,
      logQueries: false,
    } as Parameters<typeof createPrismaClient>[0]);
    const outboxStore = new PrismaOutboxStore(prisma);
    const outbox = new OutboxWriter({
      store: outboxStore,
      translator: new CatalogEventTranslator(),
      serializer: new InMemoryEventSerializer(),
      clock,
      producer: "catalog",
    });
    const context = rootEventContext(ids, tenantId);
    const deps = { prisma, outbox, context, tenantId };
    return {
      prisma,
      products: new PrismaProductRepository(deps),
      brands: new PrismaBrandRepository(deps),
      categories: new PrismaCategoryRepository(deps),
      collections: new PrismaCollectionRepository(deps),
      unitOfWork: new PrismaUnitOfWork(prisma),
      outboxStore,
    };
  }

  function newProduct(): Product {
    const selection = unwrap(VariantSelection.create({ Size: "S" }));
    const variant = Variant.create(
      UniqueEntityId.from(ids.generate()),
      unwrap(Sku.create(`SKU-${ids.generate()}`)),
      unwrap(Money.create(1999, "USD")),
      selection,
    );
    return Product.create(
      UniqueEntityId.from(ids.generate()),
      {
        sku: unwrap(Sku.create(`P-${ids.generate()}`)),
        name: "Toy Wagon",
        slug: unwrap(Slug.create(`toy-wagon-${ids.generate()}`)),
        options: [ProductOption.from("Size", ["S", "M"])],
        seo: unwrap(Seo.create({ title: "Best Toy Wagon" })),
        brand: unwrap(BrandRef.create(crypto.randomUUID())),
        categories: [unwrap(CategoryRef.create(crypto.randomUUID()))],
        variants: [variant],
      },
      ids.generate(),
      clock.now(),
    );
  }

  it("round-trips the extended product: options, SEO, brand, categories, variant selection", async () => {
    const { prisma, products, unitOfWork } = wire();
    const product = newProduct();

    await unitOfWork.run(async (tx) => products.save(product, tx));
    const loaded = await products.findById(product.id.toString());

    expect(loaded).not.toBeNull();
    expect(loaded?.version).toBe(1);
    expect(loaded?.options).toHaveLength(1);
    expect(loaded?.options[0]?.name).toBe("Size");
    expect(loaded?.seo.title).toBe("Best Toy Wagon");
    expect(loaded?.brand?.value).toBe(product.brand?.value);
    expect(loaded?.categories).toHaveLength(1);
    expect(loaded?.variants[0]?.selection.valueFor("Size")).toBe("S");
    await prisma.$disconnect();
  });

  it("reconciles the variant set on update (add then remove)", async () => {
    const { prisma, products, unitOfWork } = wire();
    const product = newProduct();
    await unitOfWork.run(async (tx) => products.save(product, tx));

    const reloaded = await products.findById(product.id.toString());
    if (reloaded === null) throw new Error("setup failed");
    const added = Variant.create(
      UniqueEntityId.from(ids.generate()),
      unwrap(Sku.create(`SKU-${ids.generate()}`)),
      unwrap(Money.create(2099, "USD")),
      unwrap(VariantSelection.create({ Size: "M" })),
    );
    reloaded.addVariant(added, ids.generate(), clock.now());
    await unitOfWork.run(async (tx) => products.save(reloaded, tx));

    const twoVariants = await products.findById(product.id.toString());
    expect(twoVariants?.variants).toHaveLength(2);

    if (twoVariants === null) throw new Error("reload failed");
    twoVariants.removeVariant(added.id.toString(), ids.generate(), clock.now());
    await unitOfWork.run(async (tx) => products.save(twoVariants, tx));

    const oneVariant = await products.findById(product.id.toString());
    expect(oneVariant?.variants).toHaveLength(1);
    await prisma.$disconnect();
  });

  it("round-trips a brand and a category with its parent ref", async () => {
    const { prisma, brands, categories, unitOfWork } = wire();
    const brand = Brand.create(
      UniqueEntityId.from(ids.generate()),
      { name: "Acme", slug: unwrap(Slug.create(`acme-${ids.generate()}`)) },
      ids.generate(),
      clock.now(),
    );
    const parent = Category.create(
      UniqueEntityId.from(ids.generate()),
      { name: "Root", slug: unwrap(Slug.create(`root-${ids.generate()}`)) },
      ids.generate(),
      clock.now(),
    );
    const child = Category.create(
      UniqueEntityId.from(ids.generate()),
      {
        name: "Child",
        slug: unwrap(Slug.create(`child-${ids.generate()}`)),
        parent: unwrap(CategoryRef.create(parent.id.toString())),
      },
      ids.generate(),
      clock.now(),
    );

    await unitOfWork.run(async (tx) => brands.save(brand, tx));
    await unitOfWork.run(async (tx) => categories.save(parent, tx));
    await unitOfWork.run(async (tx) => categories.save(child, tx));

    const loadedBrand = await brands.findById(brand.id.toString());
    const loadedChild = await categories.findById(child.id.toString());
    expect(loadedBrand?.name).toBe("Acme");
    expect(loadedChild?.parent?.value).toBe(parent.id.toString());
    await prisma.$disconnect();
  });

  it("writes the outbox row in the SAME transaction as the aggregate (CDC source-of-truth)", async () => {
    const { prisma, products, unitOfWork, outboxStore } = wire();
    const product = newProduct();

    await unitOfWork.run(async (tx) => products.save(product, tx));
    const pending = await outboxStore.fetchPending(500);

    expect(pending.some((entry) => entry.key === product.id.toString())).toBe(true);
    await prisma.$disconnect();
  });

  it("rejects a stale write with ConcurrencyError (no retry, no silent overwrite)", async () => {
    const { prisma, products, unitOfWork } = wire();
    const product = newProduct();
    await unitOfWork.run(async (tx) => products.save(product, tx));

    const first = await products.findById(product.id.toString());
    const second = await products.findById(product.id.toString());
    if (first === null || second === null) throw new Error("setup failed");
    first.update("Renamed A", unwrap(Slug.create(`renamed-a-${ids.generate()}`)), ids.generate(), clock.now());
    second.update("Renamed B", unwrap(Slug.create(`renamed-b-${ids.generate()}`)), ids.generate(), clock.now());

    await unitOfWork.run(async (tx) => products.save(first, tx));
    await expect(unitOfWork.run(async (tx) => products.save(second, tx))).rejects.toBeInstanceOf(
      ConcurrencyError,
    );
    await prisma.$disconnect();
  });

  it("round-trips a collection with its product membership order, and paginates via list()", async () => {
    const { prisma, collections, unitOfWork } = wire();
    const collection = Collection.create(
      UniqueEntityId.from(ids.generate()),
      { name: "Summer", slug: unwrap(Slug.create(`summer-${ids.generate()}`)) },
      ids.generate(),
      clock.now(),
    );
    collection.addProduct(unwrap(ProductRef.create(crypto.randomUUID())), ids.generate(), clock.now());
    collection.addProduct(unwrap(ProductRef.create(crypto.randomUUID())), ids.generate(), clock.now());

    await unitOfWork.run(async (tx) => collections.save(collection, tx));
    const loaded = await collections.findById(collection.id.toString());
    expect(loaded?.version).toBe(1);
    expect(loaded?.products).toHaveLength(2);

    const page = await collections.list({ first: 50 });
    expect(page.items.some((c) => c.id.toString() === collection.id.toString())).toBe(true);
    await prisma.$disconnect();
  });

  it("rejects a stale collection delete with ConcurrencyError", async () => {
    const { prisma, collections, unitOfWork } = wire();
    const collection = Collection.create(
      UniqueEntityId.from(ids.generate()),
      { name: "Doomed", slug: unwrap(Slug.create(`doomed-${ids.generate()}`)) },
      ids.generate(),
      clock.now(),
    );
    await unitOfWork.run(async (tx) => collections.save(collection, tx));

    const first = await collections.findById(collection.id.toString());
    const second = await collections.findById(collection.id.toString());
    if (first === null || second === null) throw new Error("setup failed");
    first.rename("Renamed", unwrap(Slug.create(`renamed-${ids.generate()}`)), ids.generate(), clock.now());
    second.delete(ids.generate(), clock.now());

    await unitOfWork.run(async (tx) => collections.save(first, tx));
    await expect(unitOfWork.run(async (tx) => collections.delete(second, tx))).rejects.toBeInstanceOf(
      ConcurrencyError,
    );
    await prisma.$disconnect();
  });
});
