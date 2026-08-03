import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireWishlist } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}
const clock: Clock = { now: () => new Date("2026-07-12T00:00:00.000Z") };
function wire() {
  return wireWishlist({ serializer: new InMemoryEventSerializer(), idGenerator: sequentialIds(), clock });
}

async function newWishlistId(app: ReturnType<typeof wire>): Promise<string> {
  const created = await app.wishlist.create({ customerRef: "cust-1", name: "Favorites" });
  expect(created.status).toBe(201);
  return (created.body as { wishlistId: string }).wishlistId;
}

describe("wishlist (end to end)", () => {
  it("creates, saves items, shares and moves to cart — with canonical events", async () => {
    const app = wire();
    const id = await newWishlistId(app);

    await app.wishlist.addItem({ wishlistId: id, productRef: "p1" });
    const dup = await app.wishlist.addItem({ wishlistId: id, productRef: "p1" }); // idempotent
    expect((dup.body as { itemCount: number }).itemCount).toBe(1);

    await app.wishlist.share({ wishlistId: id, shared: true });
    const moved = await app.wishlist.moveToCart({ wishlistId: id, productRef: "p1", quantity: 2 });
    expect((moved.body as { itemCount: number }).itemCount).toBe(0);

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toEqual(
      expect.arrayContaining(["wishlist.wishlist.created", "wishlist.item.added", "wishlist.wishlist.shared", "wishlist.item.moved_to_cart"]),
    );
  });

  it("removes items and archives", async () => {
    const app = wire();
    const id = await newWishlistId(app);
    await app.wishlist.addItem({ wishlistId: id, productRef: "p1" });
    await app.wishlist.removeItem({ wishlistId: id, productRef: "p1" });
    const archived = await app.wishlist.archive({ wishlistId: id });
    expect((archived.body as { status: string }).status).toBe("archived");
  });

  it("returns 404 for an unknown wishlist and 409 moving a missing item", async () => {
    const app = wire();
    expect((await app.wishlist.addItem({ wishlistId: "missing", productRef: "p1" })).status).toBe(404);
    const id = await newWishlistId(app);
    expect((await app.wishlist.moveToCart({ wishlistId: id, productRef: "nope" })).status).toBe(409);
  });
});
