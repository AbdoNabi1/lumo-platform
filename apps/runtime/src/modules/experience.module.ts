import { EXPERIENCE_PUBLISHED_EVENTS } from "@platform/experience";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Experience Builder + Layout Engine bounded context as a runtime module (Experience Platform, Sprint 5.4). Boot
 * verification only. Owns layouts only — a Canvas (Sections/Slots/nested ComponentInstances) referencing
 * Components/Content/Theme by ref, with version history + preview + scheduling + rollback. Fails the boot on a
 * missing Postgres URL or a non-conforming published event type.
 */
export function experienceModule(): RuntimeModule {
  return {
    name: "experience",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("experience requires DATABASE_URL (experiences are Postgres-backed)");
      }
      const invalid = EXPERIENCE_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) throw new Error(`experience publishes invalid event type(s): ${invalid.join(", ")}`);
    },
  };
}
