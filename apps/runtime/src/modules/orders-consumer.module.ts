import { ConsumerSupervisor } from "@platform/kafka";
import type { ModuleContext, RuntimeModule } from "../module";
import { buildPaymentCapturedRuntime } from "../composition";
import type { RuntimeMetrics } from "../metrics";

/**
 * The Kafka consumer fleet as a runtime module (Phase 4B). Reuses the existing
 * `buildPaymentCapturedRuntime` slice (Prisma outbox + inbox idempotency + retry topics + DLQ) under the
 * existing `ConsumerSupervisor` — no new event runtime, no new bus. Registers the supervisor's health as
 * readiness and flushes consumers + producer on stop (graceful drain).
 */
export function ordersConsumerModule(metrics: RuntimeMetrics): RuntimeModule {
  return {
    name: "orders-consumer",
    version: "1.0.0",
    dependsOn: ["finance", "analytics"],
    async start({ core }: ModuleContext) {
      const supervisor = new ConsumerSupervisor(core.kafka, core.logger);
      const slice = buildPaymentCapturedRuntime(core, metrics);
      supervisor.register(slice.runtime);
      core.health.register(supervisor.healthCheck());
      await supervisor.startAll();
      core.logger.info("orders consumer started", { consumers: supervisor.status().length });
      return {
        stop: async () => {
          await supervisor.stopAll();
          await slice.producer.disconnect();
        },
      };
    },
  };
}
