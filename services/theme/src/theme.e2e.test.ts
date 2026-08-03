import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireTheme } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}
const clock: Clock = { now: () => new Date("2026-07-13T00:00:00.000Z") };
function wire() {
  return wireTheme({ serializer: new InMemoryEventSerializer(), idGenerator: sequentialIds(), clock });
}

describe("theme (end to end)", () => {
  it("creates from design-token preset, overrides, publishes, rolls back — with canonical events", async () => {
    const app = wire();
    const created = await app.theme.createTheme({ key: "storefront", name: "Storefront", mode: "light" });
    expect(created.status).toBe(201);
    // seeded from @platform/design tokens → many variables
    expect((created.body as { variableCount: number }).variableCount).toBeGreaterThan(10);

    await app.theme.overrideTheme({ key: "storefront", overrides: { colors: { accent: "#ff0066" } }, note: "brand" });
    const published = await app.theme.advanceTheme({ key: "storefront", to: "published" });
    expect((published.body as { status: string; publishedVersion: number }).status).toBe("published");
    expect((published.body as { publishedVersion: number }).publishedVersion).toBe(2);

    const rolledBack = await app.theme.rollbackTheme({ key: "storefront", versionNumber: 1 });
    expect((rolledBack.body as { status: string }).status).toBe("draft");

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toEqual(
      expect.arrayContaining(["theme.theme.created", "theme.theme.updated", "theme.theme.published", "theme.theme.rolled_back"]),
    );
  });

  it("creates idempotently and 404s an unknown theme", async () => {
    const app = wire();
    const first = await app.theme.createTheme({ key: "dark", name: "Dark", mode: "dark" });
    const second = await app.theme.createTheme({ key: "dark", name: "Dark", mode: "dark" });
    expect((first.body as { key: string }).key).toBe((second.body as { key: string }).key);
    expect((await app.theme.advanceTheme({ key: "missing", to: "published" })).status).toBe(404);
  });
});
