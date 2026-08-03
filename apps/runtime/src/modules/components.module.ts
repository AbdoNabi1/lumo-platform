import { COMPONENTS_PUBLISHED_EVENTS } from "@platform/components";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Component Library bounded context as a runtime module (Experience Platform, Sprint 5.4). Boot verification only.
 * Owns the schema-driven rendering contract (properties/validation/defaults/slots/events/theme compatibility) with
 * marketplace/plugin/AI extension points. Fails the boot on a missing Postgres URL or a non-conforming event type.
 */
export function componentsModule(): RuntimeModule {
  return {
    name: "components",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error(
          "components requires DATABASE_URL (component definitions are Postgres-backed)",
        );
      }
      const invalid = COMPONENTS_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0)
        throw new Error(`components publishes invalid event type(s): ${invalid.join(", ")}`);
    },
  };
}
