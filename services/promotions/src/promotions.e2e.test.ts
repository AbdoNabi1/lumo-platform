import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wirePromotions } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}
const clock: Clock = { now: () => new Date("2026-07-12T00:00:00.000Z") };
function wire() {
  return wirePromotions({
    serializer: new InMemoryEventSerializer(),
    idGenerator: sequentialIds(),
    clock,
  });
}

const createInput = {
  name: "10% off $50+",
  type: "automatic" as const,
  priority: 5,
  stackable: true,
  usageLimit: 2,
  rules: [
    {
      conditions: [{ kind: "cart_subtotal_min" as const, threshold: 5000 }],
      reward: { kind: "percentage" as const, scope: "cart" as const, value: 10 },
    },
  ],
};

describe("promotions (end to end)", () => {
  it("creates, schedules, activates, evaluates and applies — with canonical events", async () => {
    const app = wire();
    const created = await app.promotions.create(createInput);
    expect(created.status).toBe(201);
    const id = (created.body as { promotionId: string }).promotionId;

    await app.promotions.schedule({ promotionId: id, startsAt: "2026-07-01T00:00:00.000Z" });
    const activated = await app.promotions.advance({ promotionId: id, to: "active" });
    expect((activated.body as { status: string }).status).toBe("active");

    const evaled = await app.promotions.evaluate({
      promotionId: id,
      cartSubtotalMinor: 6000,
      totalQuantity: 1,
    });
    expect((evaled.body as { applicable: boolean }).applicable).toBe(true);

    await app.promotions.apply({ promotionId: id });
    await app.drainOutbox();
    expect(app.deliveredEventTypes).toEqual(
      expect.arrayContaining([
        "promotions.promotion.created",
        "promotions.promotion.scheduled",
        "promotions.promotion.activated",
        "promotions.promotion.applied",
      ]),
    );
  });

  it("enforces usage limit and rejects invalid input", async () => {
    const app = wire();
    const id = (
      (await app.promotions.create({ ...createInput, usageLimit: 1 })).body as {
        promotionId: string;
      }
    ).promotionId;
    await app.promotions.advance({ promotionId: id, to: "active" });
    expect((await app.promotions.apply({ promotionId: id })).status).toBe(200);
    expect((await app.promotions.apply({ promotionId: id })).status).toBe(409); // limit reached
    expect((await app.promotions.create({ ...createInput, rules: [] })).status).toBe(422);
  });

  it("returns 404 for an unknown promotion", async () => {
    const app = wire();
    expect((await app.promotions.advance({ promotionId: "missing", to: "active" })).status).toBe(
      404,
    );
  });
});
