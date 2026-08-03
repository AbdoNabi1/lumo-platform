import { REVIEWS_PUBLISHED_EVENTS } from "@platform/reviews";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Reviews bounded context as a runtime module (Sprint 5.2). Boot verification only. Reviews never modifies
 * products (references product/customer refs only); moderation is replay-safe. Fails the boot on a missing
 * Postgres URL or a non-conforming event type.
 */
export function reviewsModule(): RuntimeModule {
  return {
    name: "reviews",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("reviews requires DATABASE_URL (the review record is Postgres-backed)");
      }
      const invalid = REVIEWS_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) throw new Error(`reviews publishes invalid event type(s): ${invalid.join(", ")}`);
    },
  };
}
