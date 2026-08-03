import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireFeatureFlags } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}
const clock: Clock = { now: () => new Date("2026-07-13T00:00:00.000Z") };
function wire() {
  return wireFeatureFlags({ serializer: new InMemoryEventSerializer(), idGenerator: sequentialIds(), clock, environment: "prod" });
}

describe("feature flags (end to end)", () => {
  it("creates, configures an environment, evaluates + the @platform/feature-flags adapter agrees", async () => {
    const app = wire();
    const created = await app.featureFlags.create({ key: "new-checkout", description: "New checkout" });
    expect(created.status).toBe(201);

    await app.featureFlags.setEnvironment({ key: "new-checkout", environment: "prod", enabled: true, rolloutPercentage: 100 });
    const evaled = await app.featureFlags.evaluate({ key: "new-checkout", environment: "prod", subjectId: "u1" });
    expect((evaled.body as { enabled: boolean }).enabled).toBe(true);

    // The production FeatureFlags adapter (the existing @platform/feature-flags contract) reads the same source.
    expect(await app.evaluator.isEnabled("new-checkout", { subjectId: "u1" })).toBe(true);

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toEqual(expect.arrayContaining(["feature_flags.flag.created", "feature_flags.flag.environment_updated"]));
  });

  it("kill switch disables everywhere; unknown flags are disabled", async () => {
    const app = wire();
    await app.featureFlags.create({ key: "risky" });
    await app.featureFlags.setEnvironment({ key: "risky", environment: "prod", enabled: true, rolloutPercentage: 100 });
    await app.featureFlags.advance({ key: "risky", to: "killed" });
    expect(await app.evaluator.isEnabled("risky", { subjectId: "u1" })).toBe(false);
    expect(await app.evaluator.isEnabled("does-not-exist", { subjectId: "u1" })).toBe(false);
  });

  it("creates idempotently and 404s config of an unknown flag", async () => {
    const app = wire();
    const first = await app.featureFlags.create({ key: "k" });
    const second = await app.featureFlags.create({ key: "k" });
    expect((first.body as { flagId: string }).flagId).toBe((second.body as { flagId: string }).flagId);
    expect((await app.featureFlags.setEnvironment({ key: "missing", environment: "prod", enabled: true, rolloutPercentage: 10 })).status).toBe(404);
  });
});
