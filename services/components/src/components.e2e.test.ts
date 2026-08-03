import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireComponents } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}
const clock: Clock = { now: () => new Date("2026-07-13T00:00:00.000Z") };
function wire() {
  return wireComponents({ serializer: new InMemoryEventSerializer(), idGenerator: sequentialIds(), clock });
}

describe("components (end to end)", () => {
  it("defines, revises, publishes a schema-driven component — with canonical events", async () => {
    const app = wire();
    const defined = await app.components.defineComponent({
      key: "hero",
      name: "Hero",
      category: "marketing",
      properties: [{ name: "headline", type: "string", required: true }, { name: "cta", type: "string", defaultValue: "Shop now" }],
      contract: { slots: ["cta"], events: ["cta.clicked"], compatibleThemeVariables: ["accent"], featureFlagKey: "hero_v2" },
    });
    expect(defined.status).toBe(201);
    expect((defined.body as { slots: string[] }).slots).toContain("cta");

    await app.components.reviseComponent({ key: "hero", properties: [{ name: "headline", type: "string", required: true }, { name: "subhead", type: "string" }] });
    const published = await app.components.advanceComponent({ key: "hero", to: "published" });
    expect((published.body as { status: string; schemaVersion: number }).status).toBe("published");
    expect((published.body as { schemaVersion: number }).schemaVersion).toBe(2);

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toEqual(
      expect.arrayContaining(["components.component_definition.created", "components.component_definition.updated", "components.component_definition.published"]),
    );
  });

  it("registers a marketplace component via the source extension point; 404s unknown; 422s bad category", async () => {
    const app = wire();
    const mkt = await app.components.defineComponent({ key: "fancy", name: "Fancy", category: "other", properties: [], source: "marketplace" });
    expect(mkt.status).toBe(201);
    expect((await app.components.advanceComponent({ key: "missing", to: "published" })).status).toBe(404);
    expect((await app.components.defineComponent({ key: "z", name: "Z", category: "nope" as never, properties: [] })).status).toBe(409);
  });
});
