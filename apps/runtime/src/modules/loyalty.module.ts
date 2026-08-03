import { LOYALTY_PUBLISHED_EVENTS } from "@platform/loyalty";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Loyalty bounded context as a runtime module (Sprint 5.1). Boot verification only. Loyalty owns the points
 * wallet; it captures no payment and rewards never modify orders. Fails the boot on a missing Postgres URL or a
 * non-conforming event type.
 */
export function loyaltyModule(): RuntimeModule {
  return {
    name: "loyalty",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("loyalty requires DATABASE_URL (the loyalty account is Postgres-backed)");
      }
      const invalid = LOYALTY_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) throw new Error(`loyalty publishes invalid event type(s): ${invalid.join(", ")}`);
    },
  };
}
