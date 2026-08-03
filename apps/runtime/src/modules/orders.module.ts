import { ORDERS_PUBLISHED_EVENTS } from "@platform/orders";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Orders bounded context as a runtime module (Sprint 4.7). Boot verification only — the payments-captured
 * consumer + the ADR-0012 saga are the worker's concern. It fails the boot if Orders' prerequisites are
 * missing (a Postgres URL — the order history is the Postgres-backed financial record) or if any of Orders'
 * published integration-event types violates the platform `<context>.<aggregate>.<event>` contract. Orders
 * owns the purchase lifecycle only: it never captures payment, reserves stock, or (re)calculates prices/tax/
 * shipping — those belong to Payments/Inventory/Pricing/Finance/Shipping.
 */
export function ordersModule(): RuntimeModule {
  return {
    name: "orders",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("orders requires DATABASE_URL (the order history is the Postgres-backed record)");
      }
      const invalid = ORDERS_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) {
        throw new Error(`orders publishes invalid event type(s): ${invalid.join(", ")}`);
      }
    },
  };
}
