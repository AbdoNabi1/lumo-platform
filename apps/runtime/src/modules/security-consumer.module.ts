import { ConsumerSupervisor } from "@platform/kafka";
import type { ModuleContext, RuntimeModule } from "../module";
import { wireSecurityIdentity } from "../security/wire-security-identity";
import type { RuntimeMetrics } from "../metrics";

/**
 * The Security context's **live identity** consumer fleet as a runtime module (H-2 / G-SEC-4). Reuses
 * the existing `ConsumerSupervisor` + consumer runtime (inbox idempotency + retry topics + DLQ) — no new
 * event runtime. Registers three sync slices under one supervisor:
 *
 * - consent projection (`identity.customer.consent_changed` → Postgres),
 * - relationship sync (`security.relation.written/deleted` → Keto),
 * - session sync (`security.session.revoked_all` → Kratos).
 *
 * When the Ory URLs are unset (`APP_ENV=local`) the binding is disabled and the module starts nothing —
 * the local escape hatch, mirroring the composition's permissive-authz default. Health = supervisor
 * readiness; consumers flush + producer disconnects on stop.
 */
export function securityConsumerModule(metrics: RuntimeMetrics): RuntimeModule {
  return {
    name: "security-consumer",
    version: "1.0.0",
    dependsOn: ["security"],
    async start({ core }: ModuleContext) {
      const wired = wireSecurityIdentity(core, metrics);
      if (wired === null) {
        core.logger.info("security consumer fleet not started (live identity binding disabled)");
        return {};
      }
      const supervisor = new ConsumerSupervisor(core.kafka, core.logger);
      for (const runtime of wired.runtimes) supervisor.register(runtime);
      core.health.register(supervisor.healthCheck());
      await supervisor.startAll();
      core.logger.info("security consumer fleet started", { consumers: supervisor.status().length });
      return {
        stop: async () => {
          await supervisor.stopAll();
          await wired.producer.disconnect();
        },
      };
    },
  };
}
