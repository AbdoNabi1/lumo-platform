import { CATALOG_PUBLISHED_EVENTS } from "@platform/catalog";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Catalog bounded context as a runtime module (Sprint 4.2). Boot verification only — it does NOT wire
 * business consumers. It fails the boot if Catalog's prerequisites are missing (a Postgres URL — products,
 * variants, brands and categories are Postgres-backed) or if any of Catalog's published integration-event
 * types violates the platform `<context>.<aggregate>.<event>` contract. Catalog owns product information
 * only; stock (Inventory), price (Pricing) and checkout are other contexts' concerns. This makes the
 * runtime refuse to start with a mis-declared Catalog context.
 */
export function catalogModule(): RuntimeModule {
  return {
    name: "catalog",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("catalog requires DATABASE_URL (products are Postgres-backed)");
      }
      const invalid = CATALOG_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) {
        throw new Error(`catalog publishes invalid event type(s): ${invalid.join(", ")}`);
      }
    },
  };
}
