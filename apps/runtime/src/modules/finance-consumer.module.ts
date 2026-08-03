import { ConsumerSupervisor } from "@platform/kafka";
import type { ModuleContext, RuntimeModule } from "../module";
import { buildFinanceLedgerRuntime } from "../composition";
import type { RuntimeMetrics } from "../metrics";

/**
 * The Finance ledger-posting Kafka consumer as a runtime module (Integration Sprint — Customer
 * Purchase Flow, Finance leg). Reuses `buildFinanceLedgerRuntime` under the existing
 * `ConsumerSupervisor` — the same pattern `ordersConsumerModule`/`fulfillmentConsumerModule`
 * already established. Registers the supervisor's health as readiness and flushes consumers +
 * producer on stop (graceful drain).
 */
export function financeConsumerModule(metrics: RuntimeMetrics): RuntimeModule {
  return {
    name: "finance-consumer",
    version: "1.0.0",
    dependsOn: ["finance"],
    async start({ core }: ModuleContext) {
      const supervisor = new ConsumerSupervisor(core.kafka, core.logger);
      const slice = buildFinanceLedgerRuntime(core, metrics);
      supervisor.register(slice.runtime);
      core.health.register(supervisor.healthCheck());
      await supervisor.startAll();
      core.logger.info("finance consumer started", { consumers: supervisor.status().length });
      return {
        stop: async () => {
          await supervisor.stopAll();
          await slice.producer.disconnect();
        },
      };
    },
  };
}
