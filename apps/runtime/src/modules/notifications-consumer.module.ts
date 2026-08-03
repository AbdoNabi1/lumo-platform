import { ConsumerSupervisor } from "@platform/kafka";
import type { ModuleContext, RuntimeModule } from "../module";
import { buildShipmentNotificationRuntime } from "../composition";
import type { RuntimeMetrics } from "../metrics";

/**
 * The Shipping→Notifications Kafka consumer as a runtime module (Integration Sprint, architecture
 * correction 2026-07-26). Reuses `buildShipmentNotificationRuntime` under the existing
 * `ConsumerSupervisor` — the same pattern every other consumer module this sprint established.
 * Registers the supervisor's health as readiness and flushes consumers + producer on stop.
 */
export function notificationsConsumerModule(metrics: RuntimeMetrics): RuntimeModule {
  return {
    name: "notifications-consumer",
    version: "1.0.0",
    dependsOn: ["notifications", "orders"],
    async start({ core }: ModuleContext) {
      const supervisor = new ConsumerSupervisor(core.kafka, core.logger);
      const slice = buildShipmentNotificationRuntime(core, metrics);
      supervisor.register(slice.runtime);
      core.health.register(supervisor.healthCheck());
      await supervisor.startAll();
      core.logger.info("notifications consumer started", { consumers: supervisor.status().length });
      return {
        stop: async () => {
          await supervisor.stopAll();
          await slice.producer.disconnect();
        },
      };
    },
  };
}
