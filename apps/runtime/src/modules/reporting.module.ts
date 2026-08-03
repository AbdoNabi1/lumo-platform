import { REPORTING_PUBLISHED_EVENTS } from "@platform/reporting";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Reporting (Analytics Platform) bounded context as a runtime module (Sprint 5.3). Boot verification only. The
 * report/dashboard layer over the semantic analytics engine — consumes events only, owns no business entities,
 * and references the semantic metric/dimension catalog (Analytics owns the definitions, D-064). Fails the boot
 * on a missing Postgres URL or a non-conforming event type.
 */
export function reportingModule(): RuntimeModule {
  return {
    name: "reporting",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("reporting requires DATABASE_URL (report definitions/dashboards are Postgres-backed)");
      }
      const invalid = REPORTING_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) throw new Error(`reporting publishes invalid event type(s): ${invalid.join(", ")}`);
    },
  };
}
