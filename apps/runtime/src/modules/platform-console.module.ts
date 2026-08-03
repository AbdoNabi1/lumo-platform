import { PLATFORM_CONSOLE_CONSUMED_EVENTS } from "@platform/platform-console";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Platform Console as a runtime module (SaaS Foundation, Sprint 5.6, ADR-0018 addendum-2 §J). Boot verification
 * only. A **read-model** (Lumo-internal) that projects platform-wide KPIs from Tenancy/Licensing/Usage/System
 * events — it owns no business data and publishes no events. Fails the boot on a non-conforming consumed type.
 */
export function platformConsoleModule(): RuntimeModule {
  return {
    name: "platform-console",
    version: "1.0.0",
    validate(_ctx: ModuleContext) {
      const invalid = PLATFORM_CONSOLE_CONSUMED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) throw new Error(`platform-console consumes invalid event type(s): ${invalid.join(", ")}`);
    },
  };
}
