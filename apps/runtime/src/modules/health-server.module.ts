import type { ModuleContext, RuntimeModule } from "../module";
import { startHealthServer } from "../health-server";
import type { RuntimeMetrics } from "../metrics";

/**
 * The standalone health/readiness/metrics HTTP server as a runtime module, for the worker + scheduler
 * processes (the API process serves these endpoints from its own Fastify instance). Reuses the existing
 * `startHealthServer`. Starts last (`dependsOn` the process module) so every module's health check is
 * already registered on the shared `HealthRegistry` before the server begins reporting readiness.
 */
export function healthServerModule(metrics: RuntimeMetrics, dependsOn: readonly string[]): RuntimeModule {
  return {
    name: "health-server",
    version: "1.0.0",
    dependsOn: [...dependsOn],
    start({ core }: ModuleContext) {
      const server = startHealthServer(core.health, core.config.PORT, metrics);
      return { stop: () => void server.close() };
    },
  };
}
