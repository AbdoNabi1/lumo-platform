import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireCatalog } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}

const clock: Clock = { now: () => new Date("2026-06-30T00:00:00.000Z") };

function wire() {
  return wireCatalog({
    serializer: new InMemoryEventSerializer(),
    idGenerator: sequentialIds(),
    clock,
  });
}

describe("catalog (end to end)", () => {
  it("creates and publishes a product, emitting product.published via the outbox", async () => {
    const app = wire();

    const created = await app.products.create({
      sku: "P-1",
      name: "Toy Wagon",
      slug: "toy-wagon",
      variants: [{ sku: "P-1-RED", priceAmountMinor: 1999, currency: "USD" }],
    });
    expect(created.status).toBe(201);
    const { id } = created.body as { id: string };

    const published = await app.products.publish({ productId: id });
    expect(published.status).toBe(200);

    // Creating emits `product.created`, publishing emits `product.published` — both via the outbox.
    const count = await app.drainOutbox();
    expect(count).toBe(2);
    expect(app.deliveredEventTypes).toContain("catalog.product.created");
    expect(app.deliveredEventTypes).toContain("catalog.product.published");
  });

  it("rejects an invalid slug at the boundary (422)", async () => {
    const app = wire();
    const response = await app.products.create({
      sku: "P-2",
      name: "Bad",
      slug: "Bad Slug",
      variants: [{ sku: "P-2-A", priceAmountMinor: 100, currency: "USD" }],
    });
    expect(response.status).toBe(422);
  });

  it("returns 404 when publishing a missing product", async () => {
    const app = wire();
    const response = await app.products.publish({ productId: "missing" });
    expect(response.status).toBe(404);
  });

  it("creates a category", async () => {
    const app = wire();
    const response = await app.categories.create({ name: "Outdoor", slug: "outdoor" });
    expect(response.status).toBe(201);
  });

  it("manages a product's media gallery (attach → reorder → detach), emitting the media events", async () => {
    const app = wire();
    const created = await app.products.create({
      sku: "P-3",
      name: "Camera",
      slug: "camera",
      variants: [{ sku: "P-3-A", priceAmountMinor: 4999, currency: "USD" }],
    });
    const { id } = created.body as { id: string };

    expect((await app.products.attachMedia({ productId: id, assetId: "asset-a" })).status).toBe(201);
    expect((await app.products.attachMedia({ productId: id, assetId: "asset-b" })).status).toBe(201);
    // Duplicate attach is a business-rule violation (409).
    expect((await app.products.attachMedia({ productId: id, assetId: "asset-a" })).status).toBe(409);

    // Reorder must be an exact permutation of the current gallery.
    expect(
      (await app.products.reorderMedia({ productId: id, orderedAssetIds: ["asset-b", "asset-a"] }))
        .status,
    ).toBe(200);
    expect(
      (await app.products.reorderMedia({ productId: id, orderedAssetIds: ["asset-b"] })).status,
    ).toBe(409);

    expect((await app.products.detachMedia({ productId: id, assetId: "asset-a" })).status).toBe(200);
    expect((await app.products.detachMedia({ productId: id, assetId: "missing" })).status).toBe(409);

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toContain("catalog.product.media_attached");
    expect(app.deliveredEventTypes).toContain("catalog.product.media_reordered");
    expect(app.deliveredEventTypes).toContain("catalog.product.media_detached");
  });

  it("full collection flow: create product, create two collections, move the product between them, publish", async () => {
    const app = wire();

    const product = await app.products.create({
      sku: "P-COL",
      name: "Skateboard",
      slug: "skateboard",
      variants: [{ sku: "P-COL-A", priceAmountMinor: 5999, currency: "USD" }],
    });
    const { id: productId } = product.body as { id: string };

    const summer = await app.collections.create({ name: "Summer", slug: "summer" });
    expect(summer.status).toBe(201);
    const { id: summerId } = summer.body as { id: string };
    const outdoor = await app.collections.create({ name: "Outdoor", slug: "outdoor-col" });
    const { id: outdoorId } = outdoor.body as { id: string };

    expect((await app.collections.addProduct({ collectionId: summerId, productId })).status).toBe(200);
    expect(
      (await app.collections.moveProductBetweenCollections({
        productId,
        fromCollectionId: summerId,
        toCollectionId: outdoorId,
      })).status,
    ).toBe(200);
    expect((await app.collections.publish({ collectionId: outdoorId })).status).toBe(200);

    const deleted = await app.collections.delete({ collectionId: summerId });
    expect(deleted.status).toBe(200);

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toContain("catalog.collection.created");
    expect(app.deliveredEventTypes).toContain("catalog.collection.product_added");
    expect(app.deliveredEventTypes).toContain("catalog.collection.product_removed");
    expect(app.deliveredEventTypes).toContain("catalog.collection.published");
    expect(app.deliveredEventTypes).toContain("catalog.collection.deleted");
  });

  it("soft-deletes a product and a category-with-children delete is rejected", async () => {
    const app = wire();
    const product = await app.products.create({
      sku: "P-DEL",
      name: "Old Toy",
      slug: "old-toy",
      variants: [{ sku: "P-DEL-A", priceAmountMinor: 100, currency: "USD" }],
    });
    const { id: productId } = product.body as { id: string };
    expect((await app.products.delete({ productId })).status).toBe(200);
    expect((await app.products.publish({ productId })).status).toBe(404);

    const root = await app.categories.create({ name: "RootE2E", slug: "root-e2e" });
    const { id: rootId } = root.body as { id: string };
    await app.categories.create({ name: "ChildE2E", slug: "child-e2e", parentId: rootId });
    expect((await app.categories.delete({ categoryId: rootId })).status).toBe(422);
  });
});
