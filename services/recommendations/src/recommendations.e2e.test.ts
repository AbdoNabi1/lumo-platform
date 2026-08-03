import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireRecommendations } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}
const clock: Clock = { now: () => new Date("2026-07-13T00:00:00.000Z") };
function wire() {
  return wireRecommendations({ serializer: new InMemoryEventSerializer(), idGenerator: sequentialIds(), clock });
}

describe("recommendations (end to end)", () => {
  it("creates, activates, generates a set (event-driven) — with canonical events", async () => {
    const app = wire();
    const created = await app.recommendations.create({ modelKey: "fbt", strategy: "frequently_bought_together" });
    expect(created.status).toBe(201);

    await app.recommendations.advance({ modelKey: "fbt", to: "active" });
    const generated = await app.recommendations.generate({ modelKey: "fbt", anchorRef: "p1", items: [{ productRef: "p2", score: 0.9 }, { productRef: "p3", score: 0.7 }], interactionEventId: "evt-1" });
    expect((generated.body as { setCount: number }).setCount).toBe(1);

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toEqual(
      expect.arrayContaining(["recommendations.model.created", "recommendations.model.activated", "recommendations.set.generated"]),
    );
  });

  it("is replay-safe for a redelivered interaction event", async () => {
    const app = wire();
    await app.recommendations.create({ modelKey: "fbt", strategy: "frequently_bought_together" });
    await app.recommendations.advance({ modelKey: "fbt", to: "active" });
    await app.recommendations.generate({ modelKey: "fbt", anchorRef: "p1", items: [{ productRef: "p2", score: 1 }], interactionEventId: "evt-9" });
    const replay = await app.recommendations.generate({ modelKey: "fbt", anchorRef: "p1", items: [{ productRef: "pX", score: 1 }], interactionEventId: "evt-9" }); // replay — no-op
    expect((replay.body as { setCount: number }).setCount).toBe(1);
  });

  it("creates idempotently, 404s unknown model, 422s bad strategy", async () => {
    const app = wire();
    const first = await app.recommendations.create({ modelKey: "pop", strategy: "popular" });
    const second = await app.recommendations.create({ modelKey: "pop", strategy: "popular" });
    expect((first.body as { modelId: string }).modelId).toBe((second.body as { modelId: string }).modelId);
    expect((await app.recommendations.advance({ modelKey: "missing", to: "active" })).status).toBe(404);
    expect((await app.recommendations.create({ modelKey: "bad", strategy: "nope" })).status).toBe(422);
  });
});
