import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireCart } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}

const clock: Clock = { now: () => new Date("2026-06-30T00:00:00.000Z") };

function wire() {
  return wireCart({
    serializer: new InMemoryEventSerializer(),
    idGenerator: sequentialIds(),
    clock,
  });
}

async function newCartId(app: ReturnType<typeof wire>): Promise<string> {
  const created = await app.cart.create({ customerRef: "customer-1", currency: "USD" });
  expect(created.status).toBe(201);
  return (created.body as { cartId: string }).cartId;
}

describe("cart (end to end)", () => {
  it("creates a cart, adds lines, checks out, and publishes cart.checked_out via the outbox", async () => {
    const app = wire();
    const cartId = await newCartId(app);

    const added = await app.cart.add({
      cartId,
      productId: "product-1",
      quantity: 2,
      unitPriceAmountMinor: 1500,
      currency: "USD",
    });
    expect(added.status).toBe(200);
    expect((added.body as { totalAmountMinor: number }).totalAmountMinor).toBe(3000);

    await app.cart.add({
      cartId,
      productId: "product-2",
      quantity: 1,
      unitPriceAmountMinor: 500,
      currency: "USD",
    });

    const checkedOut = await app.cart.checkOut({ cartId });
    expect(checkedOut.status).toBe(200);
    expect((checkedOut.body as { totalAmountMinor: number }).totalAmountMinor).toBe(3500);

    expect(await app.drainOutbox()).toBe(1);
    expect(app.deliveredEventTypes).toContain("cart.cart.checked_out");
  });

  it("rejects checking out an empty cart (409)", async () => {
    const app = wire();
    const cartId = await newCartId(app);
    const response = await app.cart.checkOut({ cartId });
    expect(response.status).toBe(409);
  });

  it("rejects adding an item in a currency different from the cart (409)", async () => {
    const app = wire();
    const cartId = await newCartId(app);
    const response = await app.cart.add({
      cartId,
      productId: "product-1",
      quantity: 1,
      unitPriceAmountMinor: 1000,
      currency: "EUR",
    });
    expect(response.status).toBe(409);
  });

  it("returns 404 when operating on an unknown cart", async () => {
    const app = wire();
    const response = await app.cart.add({
      cartId: "missing",
      productId: "product-1",
      quantity: 1,
      unitPriceAmountMinor: 1000,
      currency: "USD",
    });
    expect(response.status).toBe(404);
  });

  it("rejects an invalid currency at creation (422)", async () => {
    const app = wire();
    const response = await app.cart.create({ customerRef: "customer-1", currency: "dollars" });
    expect(response.status).toBe(422);
  });

  it("abandons an active cart and publishes cart.abandoned", async () => {
    const app = wire();
    const cartId = await newCartId(app);
    await app.cart.add({
      cartId,
      productId: "product-1",
      quantity: 1,
      unitPriceAmountMinor: 1000,
      currency: "USD",
    });

    expect((await app.cart.abandon({ cartId })).status).toBe(200);
    expect(await app.drainOutbox()).toBe(1);
    expect(app.deliveredEventTypes).toContain("cart.cart.abandoned");
  });
});
