import { FEATURE_REGISTRY_PUBLISHED_EVENTS } from "@platform/feature-registry";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Feature Registry bounded context as a runtime module (Enterprise Control Plane, P1.1, ADR-0027). Boot
 * verification only. Owns the single source of truth for every platform capability — versioned-immutable feature
 * definitions with dependencies, required plans/permissions/capabilities, deprecation, replacement, soft removal.
 * It owns no feature state, no subscriptions, and no developer flags. Fails the boot on a missing Postgres URL or
 * a non-conforming published event type.
 */
export function featureRegistryModule(): RuntimeModule {
  return {
    name: "feature-registry",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("feature-registry requires DATABASE_URL (feature definitions are Postgres-backed)");
      }
      const invalid = FEATURE_REGISTRY_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) throw new Error(`feature-registry publishes invalid event type(s): ${invalid.join(", ")}`);
    },
  };
}
