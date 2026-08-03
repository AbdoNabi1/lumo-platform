import { LOCALIZATION_PUBLISHED_EVENTS } from "@platform/localization";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Localization bounded context as a runtime module (Experience Platform, Sprint 5.4). Boot verification only. Owns
 * locales + translation sets + fallback chains; other contexts reference translations by ref. Fails the boot on a
 * missing Postgres URL or a non-conforming published event type.
 */
export function localizationModule(): RuntimeModule {
  return {
    name: "localization",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("localization requires DATABASE_URL (locales/translations are Postgres-backed)");
      }
      const invalid = LOCALIZATION_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) throw new Error(`localization publishes invalid event type(s): ${invalid.join(", ")}`);
    },
  };
}
