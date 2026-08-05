import { ConsumerSupervisor } from "@platform/kafka";
import { logger } from "@platform/utils";
import { loadRuntimeConfig, type RuntimeConfig } from "./config";
import {
  buildPaymentCapturedRuntime,
  buildRuntimeCore,
  buildTrackingIngestRuntime,
  type RuntimeCore,
} from "./composition";
import { startHealthServer } from "./health-server";
import { wireSecurityProvisioning } from "./security/wire-security-provisioning";
import { startRuntimeTelemetry } from "./telemetry";

/**
 * Worker entrypoint (Sprint 2.9): the Kafka consumer fleet under the `ConsumerSupervisor`
 * (health = readiness; lag via admin), starting with the platform's first real cross-context
 * flow — `payments.payment_intent.captured` → `MarkOrderPaid` over the PRODUCTION Prisma slice
 * (tx-scoped outbox, Postgres inbox idempotency, retry topics, DLQ topic + row).
 *
 * The Temporal worker joins this process when its activities become composable — blocked
 * honestly on: a price-quote use case (read side, G-8), the ADR-0013 reservation-commit
 * implementation, and payments carrying the checkout-session ref for the signal bridge
 * (ADR-0012 follow-up, G-40). Registering a worker whose activities cannot exist would be a
 * fake adapter, which this codebase does not do.
 */
export async function startWorker(
  config: RuntimeConfig,
  core?: RuntimeCore,
): Promise<ConsumerSupervisor> {
  const runtime = core ?? buildRuntimeCore(config);
  // H-03: see api.ts — same activation, this process's role suffix.
  const telemetry = startRuntimeTelemetry(config, "worker");
  const supervisor = new ConsumerSupervisor(runtime.kafka, runtime.logger);
  supervisor.register(buildPaymentCapturedRuntime(runtime));

  // C-07: the consumer of `tracking.event.captured.v1`. Until this line the collector published to
  // that topic and nothing subscribed — every beacon was accepted, written to Kafka and aged out
  // unprocessed. Config-gated (`TRACKING_INGEST_ENABLED`, default off) because the registry must be
  // seeded first; `buildTrackingIngestRuntime` returns null when it is off.
  const trackingIngest = await buildTrackingIngestRuntime(runtime);
  if (trackingIngest !== null) supervisor.register(trackingIngest);

  // H-04: bootstrapSecurity + the three principal-provisioning consumers (security-provisioning.
  // consumers.ts) had zero callers — the Security principal/role store was never populated from
  // Identity events. Config-gated (`SECURITY_PRINCIPAL_PROVISIONING`, default off); returns null when
  // it is off, same convention as buildTrackingIngestRuntime above.
  const securityProvisioning = await wireSecurityProvisioning(runtime, runtime.metrics);
  if (securityProvisioning !== null) {
    for (const consumerRuntime of securityProvisioning.runtimes)
      supervisor.register(consumerRuntime);
  }

  runtime.health.register(supervisor.healthCheck());

  await supervisor.startAll();

  // F5/F3: the worker serves no business traffic, so it has no Fastify server — but its k8s manifest
  // probes /healthz + /readyz and Prometheus scrapes /metrics on the same port (21-deployment-worker
  // .yaml). Without this surface the pod never becomes ready and liveness eventually kills it, and the
  // `messaging_messages_*_total` series (emitted in THIS process) would be unscrapeable.
  const health = startHealthServer(runtime.health, config.PORT, runtime.metrics);

  logger.info("worker started", { consumers: supervisor.status().length, env: config.APP_ENV });

  const shutdown = async (): Promise<void> => {
    logger.info("worker shutting down");
    health.close();
    await supervisor.stopAll();
    await runtime.redis.disconnect();
    await runtime.prisma.$disconnect();
    await telemetry.shutdown();
  };
  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
  return supervisor;
}

if (process.argv[1]?.endsWith("worker.ts") || process.argv[1]?.endsWith("worker.js")) {
  startWorker(loadRuntimeConfig()).catch((error: unknown) => {
    logger.error("worker failed to start", { error: String(error) });
    process.exitCode = 1;
  });
}
