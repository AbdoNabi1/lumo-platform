import { FULFILLMENT_PUBLISHED_EVENTS } from "@platform/fulfillment";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Fulfillment bounded context as a runtime module (Sprint 4.9). Boot verification only — the carrier webhook
 * receiver + the outbound port adapters (Orders/Inventory/Shipping/Notifications) are the worker/transport's
 * concern. It fails the boot if Fulfillment's prerequisites are missing (a Postgres URL — the fulfillment
 * record is Postgres-backed) or if any of Fulfillment's published integration-event types violates the
 * platform `<context>.<aggregate>.<event>` contract. Fulfillment owns the fulfillment/shipment lifecycle
 * only: it never reserves or modifies inventory, modifies orders, captures payments, or calculates
 * prices/taxes/shipping costs — those belong to Inventory/Orders/Payments/Pricing/Shipping.
 */
export function fulfillmentModule(): RuntimeModule {
  return {
    name: "fulfillment",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("fulfillment requires DATABASE_URL (the fulfillment record is Postgres-backed)");
      }
      const invalid = FULFILLMENT_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) {
        throw new Error(`fulfillment publishes invalid event type(s): ${invalid.join(", ")}`);
      }
    },
  };
}
