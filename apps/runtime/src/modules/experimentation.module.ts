import { EXPERIMENTATION_PUBLISHED_EVENTS } from "@platform/experimentation";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Experimentation bounded context as a runtime module (Sprint 5.3). Boot verification only. Owns A/B &
 * multivariate experiment analysis (variants, results, winner detection); Feature Flags own the rollout. Fails
 * the boot on a missing Postgres URL or a non-conforming event type.
 */
export function experimentationModule(): RuntimeModule {
  return {
    name: "experimentation",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("experimentation requires DATABASE_URL (the experiment record is Postgres-backed)");
      }
      const invalid = EXPERIMENTATION_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) throw new Error(`experimentation publishes invalid event type(s): ${invalid.join(", ")}`);
    },
  };
}
