import { INVENTORY_PUBLISHED_EVENTS } from "@platform/inventory";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Inventory bounded context as a runtime module (Sprint 4.3). Boot verification only — it does NOT wire
 * business consumers. It fails the boot if Inventory's prerequisites are missing (a Postgres URL — stock
 * levels, reservations and warehouses are Postgres-backed) or if any of Inventory's published
 * integration-event types violates the platform `<context>.<aggregate>.<event>` contract. Inventory owns
 * stock only; product information (Catalog), price (Pricing) and checkout are other contexts' concerns.
 */
export function inventoryModule(): RuntimeModule {
  return {
    name: "inventory",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("inventory requires DATABASE_URL (stock levels are Postgres-backed)");
      }
      const invalid = INVENTORY_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) {
        throw new Error(`inventory publishes invalid event type(s): ${invalid.join(", ")}`);
      }
    },
  };
}
