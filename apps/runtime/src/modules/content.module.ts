import { CONTENT_PUBLISHED_EVENTS } from "@platform/content";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Content Blocks bounded context as a runtime module (Experience Platform, Sprint 5.4). Boot verification only.
 * Owns reusable modular content (versioned/scheduled/localized) — decoupled from Catalog/Media. Fails the boot on
 * a missing Postgres URL or a non-conforming published event type.
 */
export function contentModule(): RuntimeModule {
  return {
    name: "content",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("content requires DATABASE_URL (content blocks are Postgres-backed)");
      }
      const invalid = CONTENT_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0)
        throw new Error(`content publishes invalid event type(s): ${invalid.join(", ")}`);
    },
  };
}
