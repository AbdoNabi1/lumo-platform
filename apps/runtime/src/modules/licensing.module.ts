import { LICENSING_PUBLISHED_EVENTS } from "@platform/licensing";
import { PLATFORM_USAGE_PUBLISHED_EVENTS } from "@platform/usage";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Licensing & Plans bounded context as a runtime module (SaaS Foundation, Sprint 5.5, ADR-0018 + addendum). Boot
 * verification only. Owns versioned plans, immutable-pinned subscriptions, entitlements, merchant overrides,
 * billing and event-sourced usage counters — it CONSUMES the generic `platform.usage.recorded` contract and owns
 * no source data. Fails the boot on a missing Postgres URL or a non-conforming published/consumed event type.
 */
export function licensingModule(): RuntimeModule {
  return {
    name: "licensing",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("licensing requires DATABASE_URL (plans/subscriptions/usage/billing are Postgres-backed)");
      }
      const invalid = [...LICENSING_PUBLISHED_EVENTS, ...PLATFORM_USAGE_PUBLISHED_EVENTS].filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) throw new Error(`licensing publishes/consumes invalid event type(s): ${invalid.join(", ")}`);
    },
  };
}
