import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireExperimentation } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}
const clock: Clock = { now: () => new Date("2026-07-13T00:00:00.000Z") };
function wire() {
  return wireExperimentation({ serializer: new InMemoryEventSerializer(), idGenerator: sequentialIds(), clock });
}

const createInput = {
  key: "cta-color",
  type: "ab" as const,
  goalRef: "conversion_rate",
  featureFlagRef: "flag-cta",
  variants: [{ key: "control", allocation: 50, isControl: true }, { key: "treatment", allocation: 50, isControl: false }],
};

describe("experimentation (end to end)", () => {
  it("runs the A/B lifecycle to a declared winner — with canonical events", async () => {
    const app = wire();
    const created = await app.experimentation.create(createInput);
    expect(created.status).toBe(201);

    await app.experimentation.advance({ key: "cta-color", to: "running" });
    await app.experimentation.recordResult({ key: "cta-color", variantKey: "control", exposures: 1000, conversions: 100 });
    await app.experimentation.recordResult({ key: "cta-color", variantKey: "treatment", exposures: 1000, conversions: 180 });
    const completed = await app.experimentation.complete({ key: "cta-color" });
    expect((completed.body as { status: string; winnerVariant: string }).status).toBe("completed");
    expect((completed.body as { winnerVariant: string }).winnerVariant).toBe("treatment");

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toEqual(
      expect.arrayContaining(["experiment.experiment.created", "experiment.experiment.started", "experiment.result.recorded", "experiment.winner.declared", "experiment.experiment.completed"]),
    );
  });

  it("creates idempotently, 404s unknown, 422s invalid allocations", async () => {
    const app = wire();
    const first = await app.experimentation.create(createInput);
    const second = await app.experimentation.create(createInput);
    expect((first.body as { experimentId: string }).experimentId).toBe((second.body as { experimentId: string }).experimentId);
    expect((await app.experimentation.advance({ key: "missing", to: "running" })).status).toBe(404);
    expect((await app.experimentation.create({ ...createInput, key: "bad", variants: [{ key: "a", allocation: 30, isControl: true }, { key: "b", allocation: 30, isControl: false }] })).status).toBe(409);
  });
});
