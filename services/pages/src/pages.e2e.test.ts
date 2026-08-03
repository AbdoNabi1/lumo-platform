import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wirePages } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}
const clock: Clock = { now: () => new Date("2026-07-13T00:00:00.000Z") };
function wire() {
  return wirePages({ serializer: new InMemoryEventSerializer(), idGenerator: sequentialIds(), clock });
}

describe("pages (end to end)", () => {
  it("creates a template + page bound to an experience, publishes — with canonical events", async () => {
    const app = wire();
    await app.pages.createTemplate({ key: "landing-tpl", name: "Landing", kind: "landing", experienceRef: "exp:base", publish: true });
    const page = await app.pages.createPage({ key: "home", path: "/", kind: "landing", templateRef: "landing-tpl", seoRef: "seo:home", themeRef: "theme:storefront" });
    expect(page.status).toBe(201);
    // experienceRef came from the template
    expect((page.body as { experienceRef: string }).experienceRef).toBe("exp:base");

    const published = await app.pages.advancePage({ key: "home", to: "published" });
    expect((published.body as { status: string }).status).toBe("published");

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toEqual(
      expect.arrayContaining(["pages.template.created", "pages.template.published", "pages.page.created", "pages.page.published"]),
    );
  });

  it("rejects duplicate routes, 404s unknown, 422s a bad path", async () => {
    const app = wire();
    await app.pages.createPage({ key: "a", path: "/dup", kind: "static", experienceRef: "exp:a" });
    expect((await app.pages.createPage({ key: "b", path: "/dup", kind: "static", experienceRef: "exp:b" })).status).toBe(409);
    expect((await app.pages.advancePage({ key: "missing", to: "published" })).status).toBe(404);
    expect((await app.pages.createPage({ key: "c", path: "no-slash", kind: "static" })).status).toBe(422);
  });
});
