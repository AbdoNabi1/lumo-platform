import { PAYMENTS_PUBLISHED_EVENTS } from "@platform/payments";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Payments bounded context as a runtime module (Sprint 4.8). Boot verification only — the PSP webhook
 * receiver + the ADR-0012 saga signals are the worker/transport's concern. It fails the boot if Payments'
 * prerequisites are missing (a Postgres URL — the payment record is Postgres-backed) or if any of Payments'
 * published integration-event types violates the platform `<context>.<aggregate>.<event>` contract. Payments
 * owns the payment lifecycle only: it never creates orders, prices, taxes, ships, reserves stock, or modifies
 * checkout/cart — those belong to Orders/Pricing/Finance/Shipping/Inventory/Checkout/Cart.
 */
export function paymentsModule(): RuntimeModule {
  return {
    name: "payments",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("payments requires DATABASE_URL (the payment record is Postgres-backed)");
      }
      const invalid = PAYMENTS_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) {
        throw new Error(`payments publishes invalid event type(s): ${invalid.join(", ")}`);
      }
    },
  };
}
