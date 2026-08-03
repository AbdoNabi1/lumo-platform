import { COUPONS_PUBLISHED_EVENTS } from "@platform/coupons";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Coupons bounded context as a runtime module (Sprint 5.1). Boot verification only. Coupons only AUTHORIZE a
 * promotion (they compute no discount). Fails the boot on a missing Postgres URL or a non-conforming event type.
 */
export function couponsModule(): RuntimeModule {
  return {
    name: "coupons",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("coupons requires DATABASE_URL (the coupon record is Postgres-backed)");
      }
      const invalid = COUPONS_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0)
        throw new Error(`coupons publishes invalid event type(s): ${invalid.join(", ")}`);
    },
  };
}
