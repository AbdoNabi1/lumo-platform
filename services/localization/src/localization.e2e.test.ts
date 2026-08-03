import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireLocalization } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}
const clock: Clock = { now: () => new Date("2026-07-13T00:00:00.000Z") };
function wire() {
  return wireLocalization({ serializer: new InMemoryEventSerializer(), idGenerator: sequentialIds(), clock });
}

describe("localization (end to end)", () => {
  it("registers locales, builds a translation set with fallback + review, publishes — with canonical events", async () => {
    const app = wire();
    expect((await app.localization.registerLocale({ code: "en-US", name: "English (US)" })).status).toBe(201);
    await app.localization.registerLocale({ code: "fr-FR", name: "French" });
    await app.localization.updateLocale({ code: "en-US", to: "default" });

    await app.localization.createTranslationSet({ key: "storefront.home", defaultLocaleRef: "en-US" });
    await app.localization.upsertTranslation({ key: "storefront.home", path: "hero.title", localeRef: "en-US", value: "Welcome" });
    await app.localization.setFallbackChain({ key: "storefront.home", localeRefs: ["fr-FR", "en-US"] });
    await app.localization.advanceTranslation({ key: "storefront.home", path: "hero.title", localeRef: "en-US", to: "translated" });
    await app.localization.advanceTranslation({ key: "storefront.home", path: "hero.title", localeRef: "en-US", to: "reviewed" });
    const published = await app.localization.publishTranslationSet({ key: "storefront.home" });
    expect(published.status).toBe(200);

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toEqual(
      expect.arrayContaining(["localization.locale.registered", "localization.locale.made_default", "localization.translation_set.created", "localization.translation_set.fallback_set", "localization.translation_set.published"]),
    );
  });

  it("registers idempotently, 422s a bad code, 404s an unknown set", async () => {
    const app = wire();
    const first = await app.localization.registerLocale({ code: "de-DE", name: "German" });
    const second = await app.localization.registerLocale({ code: "de-DE", name: "German" });
    expect((first.body as { code: string }).code).toBe((second.body as { code: string }).code);
    expect((await app.localization.registerLocale({ code: "bad", name: "X" })).status).toBe(422);
    expect((await app.localization.publishTranslationSet({ key: "missing" })).status).toBe(404);
  });
});
