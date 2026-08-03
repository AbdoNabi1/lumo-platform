import { RECOMMENDATIONS_PUBLISHED_EVENTS } from "@platform/recommendations";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Recommendations bounded context as a runtime module (Sprint 5.2, ADR-0020). Boot verification only —
 * generation is event-driven (a worker consumes interaction events, replay-safe). Recommendations owns no
 * products (relationships over the shared index only). Fails the boot on a missing Postgres URL or a
 * non-conforming event type.
 */
export function recommendationsModule(): RuntimeModule {
  return {
    name: "recommendations",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("recommendations requires DATABASE_URL (the model record is Postgres-backed)");
      }
      const invalid = RECOMMENDATIONS_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) throw new Error(`recommendations publishes invalid event type(s): ${invalid.join(", ")}`);
    },
  };
}
