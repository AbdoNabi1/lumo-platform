import { FINANCE_PUBLISHED_EVENTS } from "@platform/finance";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Finance bounded context as a runtime module (ADR-0024). Boot verification only — it does NOT wire
 * business consumers (that is a later worker-integration milestone). It fails the boot if Finance's
 * prerequisites are missing (a Postgres URL — the immutable ledger is Postgres-backed) or if any of
 * Finance's published integration-event types violates the platform `<context>.<aggregate>.<event>`
 * contract. This makes the runtime refuse to start with a mis-declared Finance context.
 */
export function financeModule(): RuntimeModule {
  return {
    name: "finance",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("finance requires DATABASE_URL (immutable ledger is Postgres-backed)");
      }
      const invalid = FINANCE_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) {
        throw new Error(`finance publishes invalid event type(s): ${invalid.join(", ")}`);
      }
    },
  };
}
