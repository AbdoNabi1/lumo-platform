import { SEO_PUBLISHED_EVENTS } from "@platform/seo";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * SEO bounded context as a runtime module (Experience Platform, Sprint 5.4). Boot verification only. Owns metadata
 * only (SeoProfile/Redirect/Sitemap/RobotsPolicy) — consumes content by ref, never owns pages. Fails the boot on a
 * missing Postgres URL or a non-conforming published event type.
 */
export function seoModule(): RuntimeModule {
  return {
    name: "seo",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("seo requires DATABASE_URL (SEO profiles/redirects/sitemaps are Postgres-backed)");
      }
      const invalid = SEO_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) throw new Error(`seo publishes invalid event type(s): ${invalid.join(", ")}`);
    },
  };
}
