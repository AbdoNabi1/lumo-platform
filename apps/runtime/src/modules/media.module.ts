import { MEDIA_LIBRARY_PUBLISHED_EVENTS } from "@platform/media";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Media Library bounded context as a runtime module (Experience Platform, Sprint 5.4). Boot verification only. The
 * organization layer over object storage (folders/tags/collections/variants/usage refs) — reuses `@platform/storage`
 * and NEVER stores files. Fails the boot on a missing Postgres URL or a non-conforming published event type.
 */
export function mediaModule(): RuntimeModule {
  return {
    name: "media",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("media requires DATABASE_URL (media library records are Postgres-backed)");
      }
      const invalid = MEDIA_LIBRARY_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) throw new Error(`media publishes invalid event type(s): ${invalid.join(", ")}`);
    },
  };
}
