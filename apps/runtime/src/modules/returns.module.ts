import { RETURNS_PUBLISHED_EVENTS } from "@platform/returns";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Returns bounded context as a runtime module (Sprint 4.11). Boot verification only — the warehouse callback
 * receiver + the outbound port adapters (Orders/Inventory/Payments/Shipping/Notifications) are the
 * worker/transport's concern. It fails the boot if Returns' prerequisites are missing (a Postgres URL — the
 * return record is Postgres-backed) or if any of Returns' published integration-event types violates the
 * platform `<context>.<aggregate>.<event>` contract. Returns owns the RMA lifecycle only: it never captures
 * refunds, moves stock, modifies orders/shipments/fulfillment, or calculates prices/taxes — those belong to
 * Payments/Inventory/Orders/Shipping/Fulfillment/Pricing.
 */
export function returnsModule(): RuntimeModule {
  return {
    name: "returns",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("returns requires DATABASE_URL (the return record is Postgres-backed)");
      }
      const invalid = RETURNS_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) {
        throw new Error(`returns publishes invalid event type(s): ${invalid.join(", ")}`);
      }
    },
  };
}
