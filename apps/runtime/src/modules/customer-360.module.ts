import { CUSTOMER360_PUBLISHED_EVENTS } from "@platform/customer-360";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Customer 360 — Identity Engine (Phase 6.1) + Profile Engine (Phase 6.2), D-058,
 * docs/platform/03-CUSTOMER_360_SPEC.md. Read-model-first: owns no source data, stitches identity on
 * top of `@platform/tracking`'s event graph, and materializes a profile projection reusing that
 * resolution. Boot-verification only, same as `identityModule` at this stage — production wiring
 * (Prisma stores, `ProfileProjectionWorker` as a scheduled job, and any upstream event consumer that
 * calls `UpdateProfileProjection`) is deferred to a future hardening pass, matching the Phase 6.1
 * audit's own documented deferral (§13.1) rather than partially wiring one capability ahead of the
 * other.
 */
export function customer360Module(): RuntimeModule {
  return {
    name: "customer360",
    version: "0.1.0",
    dependsOn: ["tracking"],
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error(
          "customer360 requires DATABASE_URL (identity graph/decisions are Postgres-backed)",
        );
      }
      const invalid = CUSTOMER360_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) {
        throw new Error(`customer360 publishes invalid event type(s): ${invalid.join(", ")}`);
      }
    },
  };
}
