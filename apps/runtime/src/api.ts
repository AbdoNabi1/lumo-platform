import { createAdminHttpApi } from "@platform/admin";
import { logger } from "@platform/utils";
import { loadRuntimeConfig, type RuntimeConfig } from "./config";
import { buildRuntimeCore, type RuntimeCore } from "./composition";

/**
 * API entrypoint (Sprint 2.9): the admin surface behind the full production pipeline —
 * JwtVerifier authentication, Keto-backed authorization (fail-closed outside local), Redis rate
 * limiting + idempotency, tenant-first resolution, health/ready/metrics/OpenAPI. gRPC binding
 * joins this process when the first internal caller (saga activities via api-clients, G-18)
 * exists — binding a port with zero callers would be decoration, not composition.
 *
 * KNOWN GAP (G-39): `createAdminHttpApi` still composes the Phase-1 IN-MEMORY context slices —
 * the per-context production wiring (Prisma-backed `wireOrders` etc.) is the next composition
 * seam. The transport/auth/redis wiring here is final; the persistence wiring inside the facade
 * is not. Recorded in the gap register — not hidden.
 */
export async function startApi(config: RuntimeConfig, core?: RuntimeCore): Promise<void> {
  const runtime = core ?? buildRuntimeCore(config);
  const app = await createAdminHttpApi({
    serializer: runtime.serializer,
    idGenerator: runtime.idGenerator,
    clock: runtime.clock,
    accessControl: runtime.accessControl,
    authenticator: runtime.authenticator,
    rateLimiter: runtime.rateLimiter,
    idempotencyKeys: runtime.idempotencyKeys,
    responseCache: runtime.redis.cache,
    health: runtime.health,
  });
  await app.listen({ port: config.PORT, host: "0.0.0.0" });
  logger.info("api listening", { port: config.PORT, env: config.APP_ENV });

  const shutdown = async (): Promise<void> => {
    logger.info("api shutting down");
    await app.close();
    await runtime.redis.disconnect();
    await runtime.prisma.$disconnect();
  };
  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
}

if (process.argv[1]?.endsWith("api.ts") || process.argv[1]?.endsWith("api.js")) {
  startApi(loadRuntimeConfig()).catch((error: unknown) => {
    logger.error("api failed to start", { error: String(error) });
    process.exitCode = 1;
  });
}
