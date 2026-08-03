import { CHECKOUT_PUBLISHED_EVENTS } from "@platform/checkout";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Checkout bounded context as a runtime module (Sprint 4.6). Boot verification only — it does NOT wire
 * the ADR-0012 purchase saga (that is the saga worker). It fails the boot if Checkout's prerequisites are
 * missing (a Postgres URL — checkout sessions are Postgres-backed) or if any of Checkout's published
 * integration-event types violates the platform `<context>.<aggregate>.<event>` contract. Checkout is an
 * orchestration context: it never reserves stock, prices, calculates tax/shipping, creates orders or
 * captures payments — those belong to Inventory/Pricing/Finance/Shipping/Orders/Payments.
 */
export function checkoutModule(): RuntimeModule {
  return {
    name: "checkout",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("checkout requires DATABASE_URL (checkout sessions are Postgres-backed)");
      }
      const invalid = CHECKOUT_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) {
        throw new Error(`checkout publishes invalid event type(s): ${invalid.join(", ")}`);
      }
    },
  };
}
