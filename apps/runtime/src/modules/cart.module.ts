import { CART_PUBLISHED_EVENTS } from "@platform/cart";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Cart bounded context as a runtime module (Sprint 4.5). Boot verification only — it does NOT wire
 * business consumers. It fails the boot if Cart's prerequisites are missing (a Postgres URL — carts are
 * the durable, outbox-backed source of truth; Redis only fronts them) or if any of Cart's published
 * integration-event types violates the platform `<context>.<aggregate>.<event>` contract. Cart owns cart
 * behavior only — products (Catalog), stock (Inventory), prices (Pricing), totals (Checkout), orders and
 * payments are other contexts' concerns.
 */
export function cartModule(): RuntimeModule {
  return {
    name: "cart",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("cart requires DATABASE_URL (carts are the durable outbox-backed source of truth)");
      }
      const invalid = CART_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) {
        throw new Error(`cart publishes invalid event type(s): ${invalid.join(", ")}`);
      }
    },
  };
}
