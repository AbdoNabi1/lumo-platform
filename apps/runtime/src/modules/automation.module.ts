import { AUTOMATION_PUBLISHED_EVENTS } from "@platform/automation";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Automation bounded context as a runtime module (Sprint 5.3). Boot verification only. Event-driven & scheduled
 * workflows with retry/dead-letter + idempotent, replay-safe execution. Orchestrates only — owns no business
 * entities; dispatches actions through ports/events. Fails the boot on a missing Postgres URL or a
 * non-conforming event type.
 */
export function automationModule(): RuntimeModule {
  return {
    name: "automation",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("automation requires DATABASE_URL (the workflow record is Postgres-backed)");
      }
      const invalid = AUTOMATION_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) throw new Error(`automation publishes invalid event type(s): ${invalid.join(", ")}`);
    },
  };
}
