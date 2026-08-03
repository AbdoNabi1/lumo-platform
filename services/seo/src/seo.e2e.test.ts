import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireSeo } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}
const clock: Clock = { now: () => new Date("2026-07-13T00:00:00.000Z") };
function wire() {
  return wireSeo({ serializer: new InMemoryEventSerializer(), idGenerator: sequentialIds(), clock });
}

describe("seo (end to end)", () => {
  it("profiles + publish, redirect, sitemap, robots — with canonical events", async () => {
    const app = wire();
    await app.seo.createSeoProfile({ targetRef: "page:home", title: "Home", description: "Welcome" });
    const updated = await app.seo.updateSeoProfile({ targetRef: "page:home", canonicalUrl: "https://shop.example/", robots: { index: true, follow: false }, openGraph: { "og:title": "Home" }, publish: true });
    expect((updated.body as { status: string; robots: string }).robots).toBe("index,nofollow");
    expect((updated.body as { status: string }).status).toBe("published");

    await app.seo.createRedirect({ fromPath: "/old", toPath: "/new", kind: "permanent" });
    const sitemap = await app.seo.generateSitemap({ key: "default", entries: [{ loc: "https://shop.example/" }, { loc: "https://shop.example/products", priority: 0.8 }] });
    expect((sitemap.body as { entryCount: number }).entryCount).toBe(2);
    await app.seo.updateRobotsPolicy({ key: "default", rules: [{ userAgent: "*", allow: ["/"], disallow: ["/admin"] }], sitemapUrl: "https://shop.example/sitemap.xml" });

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toEqual(
      expect.arrayContaining(["seo.seo_profile.created", "seo.seo_profile.published", "seo.redirect.created", "seo.sitemap.generated", "seo.robots_policy.updated"]),
    );
  });

  it("creates idempotently, 404s unknown profile, 422s a bad sitemap priority", async () => {
    const app = wire();
    const first = await app.seo.createSeoProfile({ targetRef: "page:x", title: "X", description: "d" });
    const second = await app.seo.createSeoProfile({ targetRef: "page:x", title: "X", description: "d" });
    expect((first.body as { targetRef: string }).targetRef).toBe((second.body as { targetRef: string }).targetRef);
    expect((await app.seo.updateSeoProfile({ targetRef: "missing", title: "M" })).status).toBe(404);
    expect((await app.seo.generateSitemap({ key: "bad", entries: [{ loc: "https://x", priority: 5 }] })).status).toBe(422);
  });
});
