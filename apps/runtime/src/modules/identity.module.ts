import { IDENTITY_PUBLISHED_EVENTS } from "@platform/identity";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Identity bounded context as a runtime module (Sprint 4.1). Boot verification only — it does NOT wire
 * business consumers. It fails the boot if Identity's prerequisites are missing (a Postgres URL — users,
 * organizations and memberships are Postgres-backed) or if any of Identity's published integration-event
 * types violates the platform `<context>.<aggregate>.<event>` contract. Identity owns identity data only;
 * it does not verify authorization (Keto / ADR-0007/0023) nor tenancy (ADR-0008) — those are other
 * modules' concerns. This makes the runtime refuse to start with a mis-declared Identity context.
 */
export function identityModule(): RuntimeModule {
  return {
    name: "identity",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("identity requires DATABASE_URL (users/orgs/memberships are Postgres-backed)");
      }
      const invalid = IDENTITY_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) {
        throw new Error(`identity publishes invalid event type(s): ${invalid.join(", ")}`);
      }
    },
  };
}
