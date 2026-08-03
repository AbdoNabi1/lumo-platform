import { WISHLIST_PUBLISHED_EVENTS } from "@platform/wishlist";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Wishlist bounded context as a runtime module (Sprint 5.1). Boot verification only. Wishlist stores product
 * references only (it owns no product data) and never modifies the cart directly. Fails the boot on a missing
 * Postgres URL or a non-conforming event type.
 */
export function wishlistModule(): RuntimeModule {
  return {
    name: "wishlist",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("wishlist requires DATABASE_URL (the wishlist record is Postgres-backed)");
      }
      const invalid = WISHLIST_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) throw new Error(`wishlist publishes invalid event type(s): ${invalid.join(", ")}`);
    },
  };
}
