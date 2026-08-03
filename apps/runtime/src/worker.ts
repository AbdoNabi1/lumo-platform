import { logger } from "@platform/utils";
import { loadRuntimeConfig, type RuntimeConfig } from "./config";
import { buildRuntimeCore, type RuntimeCore } from "./composition";
import { RuntimeMetrics } from "./metrics";
import { createShutdown } from "./shutdown";
import { createPlatformRuntime } from "./platform";
import { ordersConsumerModule } from "./modules/orders-consumer.module";
import { fulfillmentConsumerModule } from "./modules/fulfillment-consumer.module";
import { financeConsumerModule } from "./modules/finance-consumer.module";
import { notificationsConsumerModule } from "./modules/notifications-consumer.module";
import { purchaseSagaModule } from "./modules/purchase-saga.module";
import { securityConsumerModule } from "./modules/security-consumer.module";
import { securityProvisioningModule } from "./modules/security-provisioning.module";
import { trackingIngestModule } from "./modules/tracking-ingest.module";
import { healthServerModule } from "./modules/health-server.module";
import { reportStartupDiagnostics } from "./diagnostics";
import { startRuntimeTelemetry } from "./telemetry";
import type { BootedRuntime } from "./module";

/** Bounded shutdown: force exit if graceful disconnect hangs past this window (F4). */
const SHUTDOWN_TIMEOUT_MS = 10_000;

/**
 * Worker entrypoint (Sprint 2.9; Phase 4B runtime adoption). Boots through `PlatformRuntime.boot()`:
 * verify all modules → start the Kafka consumer fleet (existing `ConsumerSupervisor` over the production
 * `payments.payment_intent.captured` → `MarkOrderPaid` slice: tx-scoped outbox, Postgres inbox
 * idempotency, retry topics, DLQ topic + row) + the Purchase Saga Temporal worker (config-gated on
 * `TEMPORAL_ADDRESS` — no live Temporal server has ever been reachable in this environment, same as
 * every other live-infra dependency; the saga itself is fully coded and proven in-process, see
 * `purchase-saga-activities.e2e.test.ts`) + the health server. Consumers flush + producer disconnects
 * on stop, in module order — the kernel owns the lifecycle; no legacy boot path remains.
 */
export async function startWorker(
  config: RuntimeConfig,
  core?: RuntimeCore,
): Promise<BootedRuntime> {
  // Start OTel first so consumer spans/metrics (incl. the security consumer fleet) export (no-op unless enabled).
  const telemetry = startRuntimeTelemetry(config, "worker");
  const runtime = core ?? buildRuntimeCore(config);
  const metrics = new RuntimeMetrics();

  const platform = createPlatformRuntime()
    .register(ordersConsumerModule(metrics))
    .register(fulfillmentConsumerModule(metrics))
    .register(financeConsumerModule(metrics))
    .register(notificationsConsumerModule(metrics))
    .register(purchaseSagaModule())
    .register(securityConsumerModule(metrics))
    .register(securityProvisioningModule(metrics))
    // M6.6.1: the tracking engine's runtime entry point. Until this line, `receiveAndDeliver` was
    // fully wired and never invoked — the platform recorded no events and could replay nothing.
    .register(trackingIngestModule(metrics))
    .register(
      healthServerModule(metrics, [
        "orders-consumer",
        "fulfillment-consumer",
        "finance-consumer",
        "notifications-consumer",
      ]),
    );
  const booted = await platform.boot(runtime);
  reportStartupDiagnostics(runtime, booted);

  const shutdown = createShutdown(
    "worker",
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
  return booted;
}

if (process.argv[1]?.endsWith("worker.ts") || process.argv[1]?.endsWith("worker.js")) {
  startWorker(loadRuntimeConfig()).catch((error: unknown) => {
    logger.error("worker failed to start", { error: String(error) });
    process.exitCode = 1;
  });
}
