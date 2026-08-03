import { logger } from "@platform/utils";
import { loadRuntimeConfig, type RuntimeConfig } from "./config";
import { buildRuntimeCore, type RuntimeCore } from "./composition";
import { RuntimeMetrics } from "./metrics";
import { createShutdown } from "./shutdown";
import { createPlatformRuntime } from "./platform";
import { httpApiModule } from "./modules/http-api.module";
import { reportStartupDiagnostics } from "./diagnostics";
import { startRuntimeTelemetry } from "./telemetry";

/** Bounded shutdown: force exit if graceful disconnect hangs past this window (F4). */
const SHUTDOWN_TIMEOUT_MS = 10_000;

/**
 * API entrypoint (Sprint 2.9; Phase 4B runtime adoption). Boots through the ONE lifecycle —
 * `PlatformRuntime.boot()` — which verifies every module (fail-closed) before starting any, then starts
 * the context-verification modules (Finance, Analytics) + the HTTP API module (JwtVerifier auth,
 * Keto-backed authz fail-closed outside local, Redis rate limiting + idempotency, tenant-first,
 * health/ready/metrics/OpenAPI). No legacy boot path remains; the module kernel owns start + shutdown.
 *
 * KNOWN GAP (G-39): the admin facade still composes the Phase-1 IN-MEMORY context slices for some
 * contexts — the per-context production wiring is a later composition seam. Transport/auth/redis wiring
 * is final; some in-facade persistence is not. Recorded in the gap register — not hidden.
 */
export async function startApi(config: RuntimeConfig, core?: RuntimeCore): Promise<void> {
  // Start OTel first so instrumentation captures boot + every request (no-op unless enabled by config).
  const telemetry = startRuntimeTelemetry(config, "api");
  const runtime = core ?? buildRuntimeCore(config);
  const metrics = new RuntimeMetrics();

  const platform = createPlatformRuntime().register(httpApiModule(metrics));
  const booted = await platform.boot(runtime);
  reportStartupDiagnostics(runtime, booted);

  const shutdown = createShutdown(
    "api",
    [
      { name: "runtime-modules", run: () => booted.stop() },
      { name: "redis", run: () => runtime.redis.disconnect() },
      { name: "prisma", run: () => runtime.prisma.$disconnect() },
      // Flush telemetry LAST so shutdown spans/metrics are exported before exit.
      { name: "telemetry", run: () => telemetry.shutdown() },
    ],
    SHUTDOWN_TIMEOUT_MS,
  );
  process.once("SIGINT", () => shutdown("SIGINT"));
  process.once("SIGTERM", () => shutdown("SIGTERM"));
}

if (process.argv[1]?.endsWith("api.ts") || process.argv[1]?.endsWith("api.js")) {
  startApi(loadRuntimeConfig()).catch((error: unknown) => {
    logger.error("api failed to start", { error: String(error) });
    process.exitCode = 1;
  });
}
