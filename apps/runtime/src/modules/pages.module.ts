import { PAGES_PUBLISHED_EVENTS } from "@platform/pages";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Dynamic Pages bounded context as a runtime module (Experience Platform, Sprint 5.4). Boot verification only. Owns
 * routing + reusable templates only — a Page binds an Experience/SEO/Theme/Locale by ref and never stores
 * duplicated content. Fails the boot on a missing Postgres URL or a non-conforming published event type.
 */
export function pagesModule(): RuntimeModule {
  return {
    name: "pages",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("pages requires DATABASE_URL (pages/templates are Postgres-backed)");
      }
      const invalid = PAGES_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) throw new Error(`pages publishes invalid event type(s): ${invalid.join(", ")}`);
    },
  };
}
