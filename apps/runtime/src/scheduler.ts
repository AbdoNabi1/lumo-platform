import { logger } from "@platform/utils";
import { loadRuntimeConfig, type RuntimeConfig } from "./config";
import { buildRuntimeCore, type RuntimeCore } from "./composition";
import { RuntimeMetrics } from "./metrics";
import { createShutdown } from "./shutdown";
import { createPlatformRuntime } from "./platform";
import { schedulerModule } from "./modules/scheduler.module";
import { healthServerModule } from "./modules/health-server.module";
import { reportStartupDiagnostics } from "./diagnostics";
import { startRuntimeTelemetry } from "./telemetry";

/** The job definitions live in the leaf `jobs` module (re-exported for back-compat). */
export { buildJobs, startJobLoop, type ScheduledJob } from "./jobs";

/** Bounded shutdown: force exit if graceful disconnect hangs past this window (F4). */
const SHUTDOWN_TIMEOUT_MS = 10_000;

/**
 * Scheduler entrypoint (Sprint 2.9; Phase 4B runtime adoption). Boots through `PlatformRuntime.boot()`:
 * verify all modules → start the interval job loop (single-flight per job via the Redis distributed
 * lock) with a liveness heartbeat probe + the health server. Cron-expression / Temporal Schedules
 * replace the interval loop when the runtime host lands (doc 26 §7); the JOB CONTRACT stays. The kernel
 * owns the lifecycle — no legacy boot path remains.
 */
export async function startScheduler(config: RuntimeConfig, core?: RuntimeCore): Promise<void> {
  // Start OTel first so scheduler job spans/metrics export (no-op unless enabled by config).
  const telemetry = startRuntimeTelemetry(config, "scheduler");
  const runtime = core ?? buildRuntimeCore(config);
  const metrics = new RuntimeMetrics();

  const platform = createPlatformRuntime()
    .register(schedulerModule())
    .register(healthServerModule(metrics, ["scheduler"]));
  const booted = await platform.boot(runtime);
  reportStartupDiagnostics(runtime, booted);
  logger.info("scheduler started", { env: config.APP_ENV });

  const shutdown = createShutdown(
    "scheduler",
    [
      { name: "runtime-modules", run: () => booted.stop() },
      { name: "redis", run: () => runtime.redis.disconnect() },
      { name: "prisma", run: () => runtime.prisma.$disconnect() },
      { name: "telemetry", run: () => telemetry.shutdown() },
    ],
    SHUTDOWN_TIMEOUT_MS,
  );
  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));
}

if (process.argv[1]?.endsWith("scheduler.ts") || process.argv[1]?.endsWith("scheduler.js")) {
  startScheduler(loadRuntimeConfig()).catch((error: unknown) => {
    logger.error("scheduler failed to start", { error: String(error) });
    process.exitCode = 1;
  });
}
