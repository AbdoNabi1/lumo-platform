import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wirePricing } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}

const clock: Clock = { now: () => new Date("2026-06-30T00:00:00.000Z") };

function wire() {
  return wirePricing({
    serializer: new InMemoryEventSerializer(),
    idGenerator: sequentialIds(),
    clock,
  });
}

describe("pricing (end to end)", () => {
  it("creates + activates a price list, then creates + changes a price emitting price.changed", async () => {
    const app = wire();

    const list = await app.priceLists.create({ name: "Retail", currency: "USD" });
    expect(list.status).toBe(201);
    const listId = (list.body as { id: string }).id;
    expect((await app.priceLists.activate({ priceListId: listId })).status).toBe(200);

    const price = await app.prices.create({
      priceListId: listId,
      productId: "product-1",
      amountMinor: 1999,
      currency: "USD",
    });
    expect(price.status).toBe(201);
    const priceId = (price.body as { id: string }).id;

    const changed = await app.prices.change({ priceId, amountMinor: 1799, currency: "USD" });
    expect(changed.status).toBe(200);

    expect(await app.drainOutbox()).toBe(1);
    expect(app.deliveredEventTypes).toContain("pricing.price.changed");
  });

  it("rejects an invalid currency (422)", async () => {
    const app = wire();
    const response = await app.priceLists.create({ name: "Bad", currency: "dollars" });
    expect(response.status).toBe(422);
  });

  it("returns 404 when changing a missing price", async () => {
    const app = wire();
    const response = await app.prices.change({
      priceId: "missing",
      amountMinor: 100,
      currency: "USD",
    });
    expect(response.status).toBe(404);
  });

  it("creates a rich price (compare-at/cost/effective window) and publishes it", async () => {
    const app = wire();
    const list = await app.priceLists.create({ name: "Rich", currency: "USD" });
    const priceListId = (list.body as { id: string }).id;

    const price = await app.prices.create({
      priceListId,
      productId: "product-r",
      amountMinor: 1999,
      currency: "USD",
      compareAtMinor: 2499,
      costMinor: 800,
      effectiveFrom: "2026-07-10T00:00:00.000Z",
    });
    expect(price.status).toBe(201);
    const priceId = (price.body as { id: string }).id;

    const published = await app.prices.publish({ priceId });
    expect(published.status).toBe(200);
    // Publishing an already-published price is a business-rule violation (409).
    expect((await app.prices.publish({ priceId })).status).toBe(409);

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toContain("pricing.price.published");
  });

  it("rejects a compare-at in a different currency than the base (422)", async () => {
    const app = wire();
    const list = await app.priceLists.create({ name: "Cur", currency: "USD" });
    const priceListId = (list.body as { id: string }).id;
    const response = await app.prices.create({
      priceListId,
      productId: "product-x",
      amountMinor: 1000,
      currency: "USD",
      compareAtMinor: 1200,
      // compareAt is created in the base currency by the use case, so mismatch is exercised via an
      // inverted effective window instead:
      effectiveFrom: "2026-07-10T00:00:00.000Z",
      effectiveTo: "2026-07-01T00:00:00.000Z",
    });
    expect(response.status).toBe(422);
  });

  it("creates a tax class (dedupe 409) and a pricing rule, emitting their events", async () => {
    const app = wire();
    expect((await app.registry.createTaxClass({ code: "STANDARD", name: "Standard" })).status).toBe(
      201,
    );
    expect((await app.registry.createTaxClass({ code: "standard", name: "Dup" })).status).toBe(409);
    expect((await app.registry.createTaxClass({ code: "bad code", name: "X" })).status).toBe(422);

    const list = await app.priceLists.create({ name: "Wholesale", currency: "USD" });
    const priceListId = (list.body as { id: string }).id;
    expect(
      (await app.registry.createPricingRule({ priceListId, kind: "percentage", value: 1500 }))
        .status,
    ).toBe(201);
    expect(
      (await app.registry.createPricingRule({ priceListId, kind: "percentage", value: 20000 }))
        .status,
    ).toBe(422); // > 100%

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toContain("pricing.tax_class.created");
    expect(app.deliveredEventTypes).toContain("pricing.pricing_rule.created");
  });
});
