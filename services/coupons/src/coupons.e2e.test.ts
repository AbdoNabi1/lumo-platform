import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireCoupons } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}
const clock: Clock = { now: () => new Date("2026-07-12T00:00:00.000Z") };
function wire() {
  return wireCoupons({
    serializer: new InMemoryEventSerializer(),
    idGenerator: sequentialIds(),
    clock,
  });
}

describe("coupons (end to end)", () => {
  it("issues, redeems (single-use → depleted) and dedupes replays — with canonical events", async () => {
    const app = wire();
    const issued = await app.coupons.issue({
      code: "save10",
      promotionRef: "promo-1",
      type: "single_use",
      scope: "public",
    });
    expect(issued.status).toBe(201);

    const redeemed = await app.coupons.redeem({
      code: "SAVE10",
      customerRef: "cust-1",
      idempotencyKey: "k1",
      orderRef: "o-1",
    });
    expect(redeemed.status).toBe(200);
    expect(
      (redeemed.body as { redeemed: boolean; status: string; promotionRef: string }).redeemed,
    ).toBe(true);
    expect((redeemed.body as { status: string }).status).toBe("depleted"); // single-use

    // Idempotent replay — same key returns redeemed:false, no double count.
    const replay = await app.coupons.redeem({
      code: "SAVE10",
      customerRef: "cust-1",
      idempotencyKey: "k1",
    });
    expect((replay.body as { redeemed: boolean }).redeemed).toBe(false);

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toEqual(
      expect.arrayContaining([
        "coupons.coupon.issued",
        "coupons.coupon.redeemed",
        "coupons.coupon.depleted",
      ]),
    );
  });

  it("rejects a second redemption of a depleted single-use coupon", async () => {
    const app = wire();
    await app.coupons.issue({
      code: "once",
      promotionRef: "promo-1",
      type: "single_use",
      scope: "public",
    });
    await app.coupons.redeem({ code: "ONCE", customerRef: "c1", idempotencyKey: "k1" });
    const second = await app.coupons.redeem({
      code: "ONCE",
      customerRef: "c2",
      idempotencyKey: "k2",
    });
    expect(second.status).toBe(409); // depleted
  });

  it("enforces customer-specific scope and multi-use limits", async () => {
    const app = wire();
    await app.coupons.issue({
      code: "vip5",
      promotionRef: "promo-1",
      type: "multi_use",
      scope: "customer_specific",
      customerRef: "cust-1",
      usageLimit: 2,
    });
    expect(
      (await app.coupons.redeem({ code: "VIP5", customerRef: "other", idempotencyKey: "k1" }))
        .status,
    ).toBe(409); // wrong customer
    expect(
      (await app.coupons.redeem({ code: "VIP5", customerRef: "cust-1", idempotencyKey: "k2" }))
        .status,
    ).toBe(200);
  });

  it("returns 404 for an unknown code and 409 on duplicate issue", async () => {
    const app = wire();
    expect(
      (await app.coupons.redeem({ code: "NONE", customerRef: "c1", idempotencyKey: "k1" })).status,
    ).toBe(404);
    await app.coupons.issue({
      code: "dup",
      promotionRef: "promo-1",
      type: "multi_use",
      scope: "public",
    });
    expect(
      (
        await app.coupons.issue({
          code: "DUP",
          promotionRef: "promo-1",
          type: "multi_use",
          scope: "public",
        })
      ).status,
    ).toBe(409);
  });
});
