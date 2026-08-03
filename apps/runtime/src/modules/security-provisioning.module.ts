import { ConsumerSupervisor, KafkaMessageProducer } from "@platform/kafka";
import type { ModuleContext, RuntimeModule } from "../module";
import type { RuntimeMetrics } from "../metrics";
import { wireSecurityRuntime } from "../security/wire-security-runtime";
import { bootstrapSecurity } from "../security/bootstrap-security";
import { buildProcessedConsumer } from "../security/consumer-runtime";
import {
  AssignRoleOnMembershipCreated,
  DisablePrincipalOnUserDeactivated,
  ProvisionPrincipalOnUserCreated,
} from "../security/security-provisioning.consumers";

/**
 * The Security **principal-provisioning** runtime module (P2.0.2 blockers A / B / D / E). It closes the
 * P2.0.1 blocker-A gap: nothing at runtime ever composed the Prisma-backed Security context or created a
 * Security Principal, so mounting the zero-trust guard would deny all traffic. This module:
 *
 *  1. composes the Prisma Security context (`wireSecurityRuntime`) — the durable decision + admin surface;
 *  2. **bootstraps** the baseline roles / policy / tenant profile (idempotent, `bootstrapSecurity`);
 *  3. starts the provisioning consumer fleet that projects `identity.*` events into Security principals +
 *     role assignments (reusing `RegisterPrincipal` / `AssignRole` / `TransitionPrincipal`).
 *
 * Gated by `SECURITY_PRINCIPAL_PROVISIONING` (default `off` ⇒ nothing starts — zero behaviour change).
 * When on, bootstrap must succeed or the module fails to start (fail-closed, rolled back by the kernel).
 * Runs in the worker (event consumption + one-time seeding); the API process reads the seeded store.
 */
export function securityProvisioningModule(metrics: RuntimeMetrics): RuntimeModule {
  return {
    name: "security-provisioning",
    version: "1.0.0",
    dependsOn: ["security"],
    async start({ core }: ModuleContext) {
      if (!core.config.SECURITY_PRINCIPAL_PROVISIONING) {
        core.logger.info("security provisioning not started (SECURITY_PRINCIPAL_PROVISIONING=off)");
        return {};
      }

      const wired = wireSecurityRuntime(core);
      // One-time idempotent baseline provisioning (roles / policy / tenant profile) — fail-closed.
      await bootstrapSecurity(wired.security, core.config.TENANT_DEFAULT_ID, core.logger);

      const producer = new KafkaMessageProducer(core.kafka);
      const deps = { security: wired.security, logger: core.logger };
      const supervisor = new ConsumerSupervisor(core.kafka, core.logger);
      supervisor.register(
        buildProcessedConsumer(
          core,
          new ProvisionPrincipalOnUserCreated(deps),
          "security.principal-provisioning",
          producer,
          metrics,
        ),
      );
      supervisor.register(
        buildProcessedConsumer(
          core,
          new DisablePrincipalOnUserDeactivated(deps),
          "security.principal-provisioning",
          producer,
          metrics,
        ),
      );
      supervisor.register(
        buildProcessedConsumer(
          core,
          new AssignRoleOnMembershipCreated(deps),
          "security.principal-provisioning",
          producer,
          metrics,
        ),
      );
      core.health.register(supervisor.healthCheck());
      await supervisor.startAll();
      core.logger.info("security provisioning fleet started", {
        consumers: supervisor.status().length,
      });

      return {
        stop: async () => {
          await supervisor.stopAll();
          await producer.disconnect();
        },
      };
    },
  };
}
