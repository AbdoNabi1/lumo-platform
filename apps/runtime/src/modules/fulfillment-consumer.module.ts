import { ConsumerSupervisor } from "@platform/kafka";
import type { ModuleContext, RuntimeModule } from "../module";
import { buildFulfillmentTriggerRuntime } from "../composition";
import type { RuntimeMetrics } from "../metrics";

/**
 * The Fulfillment-trigger Kafka consumer as a runtime module (Integration Sprint — Customer
 * Purchase Flow). Reuses `buildFulfillmentTriggerRuntime` (tx-scoped outbox + Postgres inbox
 * idempotency + retry topics + DLQ) under the existing `ConsumerSupervisor` — the same pattern
 * `ordersConsumerModule` already established for `payments.payment_intent.captured` →
 * `MarkOrderPaid`. Registers the supervisor's health as readiness and flushes consumers + producer
 * on stop (graceful drain).
 */
export function fulfillmentConsumerModule(metrics: RuntimeMetrics): RuntimeModule {
  return {
    name: "fulfillment-consumer",
    version: "1.0.0",
    dependsOn: ["fulfillment"],
    async start({ core }: ModuleContext) {
      const supervisor = new ConsumerSupervisor(core.kafka, core.logger);
      const slice = buildFulfillmentTriggerRuntime(core, metrics);
      supervisor.register(slice.runtime);
      core.health.register(supervisor.healthCheck());
      await supervisor.startAll();
      core.logger.info("fulfillment consumer started", { consumers: supervisor.status().length });
      return {
        stop: async () => {
          await supervisor.stopAll();
          await slice.producer.disconnect();
        },
      };
    },
  };
}
