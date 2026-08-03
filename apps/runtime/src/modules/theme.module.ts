import { THEME_PUBLISHED_EVENTS } from "@platform/theme";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Theme System bounded context as a runtime module (Experience Platform, Sprint 5.4). Boot verification only. Owns
 * appearance only — themes are seeded from the frozen `@platform/design` tokens (never duplicated) with version
 * history + rollback. Fails the boot on a missing Postgres URL or a non-conforming published event type.
 */
export function themeModule(): RuntimeModule {
  return {
    name: "theme",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("theme requires DATABASE_URL (themes are Postgres-backed)");
      }
      const invalid = THEME_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) throw new Error(`theme publishes invalid event type(s): ${invalid.join(", ")}`);
    },
  };
}
