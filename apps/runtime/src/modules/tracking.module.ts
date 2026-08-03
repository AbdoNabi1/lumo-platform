import { DELIVERY_PHASES, PIPELINE_STAGES, REPLAY_STAGES } from "@platform/tracking";

import type { ModuleContext, RuntimeModule } from "../module";

/**
 * Universal Event & Tracking Platform as a runtime module (P5, ADR-0032, D-077). **Platform
 * Foundation, not a bounded context** — it imports no commerce context and every collaborator
 * (consent, identity, registry, storage, transport) arrives as an outbound port bound in
 * `wire-tracking-runtime`.
 *
 * Boot verification is fail-closed on the things whose absence would corrupt replay *silently*
 * rather than loudly: the Postgres URL backing the immutable Event Record store, and the invariants
 * that make replay deterministic. Those invariants are asserted at boot as well as in tests because
 * a build that shipped with a reordered phase list would otherwise deliver events before recording
 * them, and nothing at runtime would notice.
 */
export function trackingModule(): RuntimeModule {
  return {
    name: "tracking",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error(
          "tracking requires DATABASE_URL — the Event Record store is the replay source of truth, not telemetry",
        );
      }

      // The record must be durable BEFORE anything leaves for a vendor. If this ordering were ever
      // inverted, an event could reach a destination with no record that it did — unreplayable and
      // invisible. Cheap to assert, catastrophic to get wrong.
      const appendAt = DELIVERY_PHASES.indexOf("append_record");
      const deliverAt = DELIVERY_PHASES.indexOf("deliver");
      if (appendAt === -1 || deliverAt === -1 || appendAt > deliverAt) {
        throw new Error("tracking: event record must be appended before delivery");
      }

      // Replay must never re-run a stage that would rebuild the event from current state.
      const forbidden = ["normalize", "platform_mapping", "identity_stitching", "attribution"];
      const permitted = new Set<string>(REPLAY_STAGES);
      const leaked = forbidden.filter((stage) => permitted.has(stage));
      if (leaked.length > 0) {
        throw new Error(`tracking: replay must not execute ${leaked.join(", ")}`);
      }

      if (!PIPELINE_STAGES.includes("pii_hashing")) {
        throw new Error("tracking: the PII hashing stage is mandatory before any vendor forward");
      }
    },
    // No health check is contributed deliberately. Postgres liveness — which is what backs the
    // Event Record store — is already registered once by the composition root, and re-probing it
    // under a tracking-specific name would report the same fact twice. Replay *readiness* (queue
    // depth, dead-letter size, payload-integrity failures) is derived by `deriveReplayHealth` from
    // sampled counters this module cannot see; returning a hardcoded "healthy" here instead would
    // be a placebo probe that reports green while replay is refusing every event.
  };
}
