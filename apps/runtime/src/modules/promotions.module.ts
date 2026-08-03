import { PROMOTIONS_PUBLISHED_EVENTS } from "@platform/promotions";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Promotions bounded context as a runtime module (Sprint 5.1). Boot verification only. Fails the boot if the
 * Postgres URL is missing or any published event violates the `<context>.<aggregate>.<event>` contract.
 * Promotions only DETERMINES a discount (Pricing owns prices; Checkout applies promotions; Orders snapshot).
 */
export function promotionsModule(): RuntimeModule {
  return {
    name: "promotions",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("promotions requires DATABASE_URL (the promotion record is Postgres-backed)");
      }
      const invalid = PROMOTIONS_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) throw new Error(`promotions publishes invalid event type(s): ${invalid.join(", ")}`);
    },
  };
}
