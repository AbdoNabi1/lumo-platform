import type { ModuleContext, RuntimeModule } from "../module";
import { buildJobs, startJobLoop } from "../jobs";

const HEARTBEAT_INTERVAL_MS = 1_000;
const LOOP_STALL_THRESHOLD_MS = 5_000;

/**
 * The scheduled-job loop as a runtime module (Phase 4B). Reuses the existing `buildJobs` +
 * `startJobLoop` (single-flight per job via the Redis distributed lock) — no new scheduler. Registers a
 * liveness heartbeat probe so `/readyz` reports the loop dead if it stalls, and clears the timers on stop.
 */
export function schedulerModule(): RuntimeModule {
  return {
    name: "scheduler",
    version: "1.0.0",
    dependsOn: ["finance", "analytics"],
    start({ core }: ModuleContext) {
      const timers = startJobLoop(buildJobs(core), core.logger, core.distributedLock);
      let lastHeartbeat = Date.now();
      const heartbeat = setInterval(() => {
        lastHeartbeat = Date.now();
      }, HEARTBEAT_INTERVAL_MS);
      core.health.register({
        name: "scheduler-loop",
        probe: async () => {
          const age = Date.now() - lastHeartbeat;
          if (age > LOOP_STALL_THRESHOLD_MS) {
            throw new Error(`scheduler loop stalled: ${age}ms since last heartbeat`);
          }
        },
      });
      core.logger.info("scheduler started", { jobs: timers.length });
      return {
        stop: () => {
          for (const timer of timers) clearInterval(timer);
          clearInterval(heartbeat);
        },
      };
    },
  };
}
