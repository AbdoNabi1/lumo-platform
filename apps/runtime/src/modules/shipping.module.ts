import { SHIPPING_PUBLISHED_EVENTS } from "@platform/shipping";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Shipping bounded context as a runtime module (Sprint 4.10). Boot verification only — the carrier webhook
 * receiver + the outbound port adapters (Fulfillment/Carrier/Notifications) are the worker/transport's concern.
 * It fails the boot if Shipping's prerequisites are missing (a Postgres URL — the shipment record is
 * Postgres-backed) or if any of Shipping's published integration-event types violates the platform
 * `<context>.<aggregate>.<event>` contract. Shipping owns the carrier shipment lifecycle only: it never
 * modifies orders/fulfillment, moves stock, captures payments, or calculates prices/taxes/checkout totals —
 * those belong to Orders/Fulfillment/Inventory/Payments/Pricing/Checkout.
 */
export function shippingModule(): RuntimeModule {
  return {
    name: "shipping",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("shipping requires DATABASE_URL (the shipment record is Postgres-backed)");
      }
      const invalid = SHIPPING_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) {
        throw new Error(`shipping publishes invalid event type(s): ${invalid.join(", ")}`);
      }
    },
  };
}
