import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireLoyalty } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}
const clock: Clock = { now: () => new Date("2026-07-12T00:00:00.000Z") };
function wire() {
  return wireLoyalty({ serializer: new InMemoryEventSerializer(), idGenerator: sequentialIds(), clock });
}

describe("loyalty (end to end)", () => {
  it("opens, earns (tier up), spends and redeems — with canonical events", async () => {
    const app = wire();
    const opened = await app.loyalty.open({ customerRef: "cust-1" });
    expect(opened.status).toBe(201);
    const id = (opened.body as { accountId: string }).accountId;

    await app.loyalty.earn({ accountId: id, points: 1200, idempotencyKey: "k1", ref: "order-1" });
    const afterEarn = await app.loyalty.earn({ accountId: id, points: 1200, idempotencyKey: "k1" }); // idempotent
    expect((afterEarn.body as { balance: number; tier: string }).balance).toBe(1200);
    expect((afterEarn.body as { tier: string }).tier).toBe("silver");

    await app.loyalty.spend({ accountId: id, points: 200, idempotencyKey: "k2" });
    const redeemed = await app.loyalty.redeem({ accountId: id, rewardKey: "free_ship", pointsCost: 500, idempotencyKey: "k3" });
    expect((redeemed.body as { balance: number }).balance).toBe(500);

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toEqual(
      expect.arrayContaining(["loyalty.account.opened", "loyalty.points.earned", "loyalty.tier.upgraded", "loyalty.points.spent", "loyalty.reward.redeemed"]),
    );
  });

  it("opens idempotently for the same customer", async () => {
    const app = wire();
    const first = await app.loyalty.open({ customerRef: "cust-9" });
    const second = await app.loyalty.open({ customerRef: "cust-9" });
    expect((first.body as { accountId: string }).accountId).toBe((second.body as { accountId: string }).accountId);
  });

  it("rewards a referral as its own event", async () => {
    const app = wire();
    const id = (((await app.loyalty.open({ customerRef: "cust-2" })).body) as { accountId: string }).accountId;
    await app.loyalty.earn({ accountId: id, points: 100, idempotencyKey: "r1", kind: "referral", ref: "referred-cust" });
    await app.drainOutbox();
    expect(app.deliveredEventTypes).toContain("loyalty.referral.rewarded");
  });

  it("returns 404 for an unknown account and 409 on overspend", async () => {
    const app = wire();
    expect((await app.loyalty.earn({ accountId: "missing", points: 10, idempotencyKey: "k1" })).status).toBe(404);
    const id = (((await app.loyalty.open({ customerRef: "cust-3" })).body) as { accountId: string }).accountId;
    expect((await app.loyalty.spend({ accountId: id, points: 999, idempotencyKey: "k2" })).status).toBe(409);
  });
});
