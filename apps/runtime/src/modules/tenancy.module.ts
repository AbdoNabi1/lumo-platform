import { TENANCY_PUBLISHED_EVENTS } from "@platform/tenancy";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Tenancy bounded context as a runtime module (SaaS Foundation, Sprint 5.5, ADR-0008 addendum). Boot verification
 * only. Upstream of everything — owns tenant identity (Tenant + Workspace); the `tenantId` primitive is unchanged.
 * Fails the boot on a missing Postgres URL or a non-conforming published event type.
 */
export function tenancyModule(): RuntimeModule {
  return {
    name: "tenancy",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("tenancy requires DATABASE_URL (tenants/workspaces are Postgres-backed)");
      }
      const invalid = TENANCY_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) throw new Error(`tenancy publishes invalid event type(s): ${invalid.join(", ")}`);
    },
  };
}
