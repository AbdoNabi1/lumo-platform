import { PRICING_PUBLISHED_EVENTS } from "@platform/pricing";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Pricing bounded context as a runtime module (Sprint 4.4). Boot verification only — it does NOT wire
 * business consumers. It fails the boot if Pricing's prerequisites are missing (a Postgres URL — prices,
 * price lists, tax classes and pricing rules are Postgres-backed) or if any of Pricing's published
 * integration-event types violates the platform `<context>.<aggregate>.<event>` contract. Pricing owns
 * price determination + publication only; products (Catalog), stock (Inventory) and checkout totals are
 * other contexts' concerns.
 */
export function pricingModule(): RuntimeModule {
  return {
    name: "pricing",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("pricing requires DATABASE_URL (prices are Postgres-backed)");
      }
      const invalid = PRICING_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) {
        throw new Error(`pricing publishes invalid event type(s): ${invalid.join(", ")}`);
      }
    },
  };
}
