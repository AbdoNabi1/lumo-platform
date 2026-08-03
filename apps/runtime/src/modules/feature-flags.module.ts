import { FEATURE_FLAGS_PUBLISHED_EVENTS } from "@platform/feature-flags-service";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Feature Flags bounded context as a runtime module (Sprint 5.3). Boot verification only. The production source
 * of truth behind the `@platform/feature-flags` contract (extends it — no duplicate). Owns rollout + targeting +
 * kill switch; never owns experiments. Fails the boot on a missing Postgres URL or a non-conforming event type.
 */
export function featureFlagsModule(): RuntimeModule {
  return {
    name: "feature-flags",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("feature-flags requires DATABASE_URL (the flag record is Postgres-backed)");
      }
      const invalid = FEATURE_FLAGS_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) throw new Error(`feature-flags publishes invalid event type(s): ${invalid.join(", ")}`);
    },
  };
}
