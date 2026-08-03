import { createAdminHttpApi } from "@platform/admin";
import { PrismaAuditTrail } from "@platform/db";
import type { HealthCheck } from "@platform/health";
import type { PermissionGuard } from "@platform/http";
import { logger } from "@platform/utils";
import type { ModuleContext, RuntimeModule } from "../module";
import type { RuntimeMetrics } from "../metrics";
import { buildPurchaseSagaTrigger } from "../composition";
import { buildSecurityHttpGuard } from "../security/wire-security-runtime";
import { trackingReadRoutes } from "../tracking/tracking-read-routes";
import { purchaseSagaRoutes } from "../purchase/purchase-saga-routes";

/**
 * The HTTP API as a runtime module (Phase 4B). Wraps the existing `createAdminHttpApi` transport — no
 * new server. Contributes the auth readiness probes (JWKS + Keto) via the health hook (registered before
 * boot), starts + listens on start, and closes the server on stop. Depends on the context‑verification
 * modules so the API only accepts traffic after Finance/Analytics have passed boot verification.
 */
export function httpApiModule(metrics: RuntimeMetrics): RuntimeModule {
  return {
    name: "http-api",
    version: "1.0.0",
    dependsOn: ["finance", "analytics"],
    health({ core }: ModuleContext): readonly HealthCheck[] {
      const checks: HealthCheck[] = [
        {
          name: "jwks",
          probe: async () => {
            const res = await fetch(core.config.AUTH_JWKS_URL);
            if (!res.ok) throw new Error(`jwks not reachable (${res.status})`);
          },
        },
      ];
      if (core.config.KETO_READ_URL !== undefined) {
        const ketoReadyUrl = new URL("/health/ready", core.config.KETO_READ_URL).toString();
        checks.push({
          name: "keto",
          probe: async () => {
            const res = await fetch(ketoReadyUrl);
            if (!res.ok) throw new Error(`keto not ready (${res.status})`);
          },
        });
      }
      return checks;
    },
    async start({ core }: ModuleContext) {
      // P2.0.2 (C): when zero-trust enforcement is enabled, mount SecurityPermissionGuard as the single
      // authorization point — every protected request then runs EvaluateAccess (authn → threat → risk →
      // device → policy → RBAC/ABAC → step-up → WORM audit). Fail-closed: building the guard requires the
      // Prisma Security context, so a mis-provisioned deployment aborts boot rather than falling open.
      // Default off ⇒ the existing AdminGuard + Keto path stays the enforcement point.
      let guard: PermissionGuard | undefined;
      if (core.config.SECURITY_ZERO_TRUST_ENFORCEMENT) {
        guard = buildSecurityHttpGuard(core);
        core.logger.info("zero-trust HTTP enforcement enabled: SecurityPermissionGuard mounted");
      }
      const app = await createAdminHttpApi({
        serializer: core.serializer,
        idGenerator: core.idGenerator,
        clock: core.clock,
        accessControl: core.accessControl,
        authenticator: core.authenticator,
        rateLimiter: core.rateLimiter,
        idempotencyKeys: core.idempotencyKeys,
        responseCache: core.redis.cache,
        health: core.health,
        metrics,
        prisma: core.prisma,
        tenantId: core.config.TENANT_DEFAULT_ID,
        // P2.0.1: persist every authorization decision to platform.audit_events (ADR-0009) instead
        // of the in-memory default — the production WORM audit sink over the existing schema.
        auditTrail: new PrismaAuditTrail(core.prisma, core.idGenerator),
        // Phase 9 hardening: threaded through so `wireAdmin` can fail loudly if this call site ever
        // stops supplying accessControl/auditTrail above — both are already explicit here, so this
        // is defense-in-depth, not a behavior change.
        appEnv: core.config.APP_ENV,
        ...(guard !== undefined ? { guard } : {}),
        // Phase 9 hardening: the Event Inspector's read side (Tracking, ADR-0032) is owned by this
        // app's own composition (its Prisma adapter can't live in `apps/admin`, which never depends
        // on Tracking) — mounted onto the SAME server via `extraRoutes` rather than a second server.
        // Integration Sprint: the purchase-saga trigger lives here for the same reason — only this
        // app's composition root (`buildPurchaseSagaTrigger`) wires every context the saga touches.
        extraRoutes: [
          ...trackingReadRoutes({ prisma: core.prisma, idGenerator: core.idGenerator }),
          ...purchaseSagaRoutes({
            tenantId: core.config.TENANT_DEFAULT_ID,
            temporalAddress: core.config.TEMPORAL_ADDRESS,
            trigger: buildPurchaseSagaTrigger(core),
          }),
        ],
      });
      await app.listen({ port: core.config.PORT, host: "0.0.0.0" });
      logger.info("api listening", { port: core.config.PORT, env: core.config.APP_ENV });
      return { stop: () => app.close() };
    },
  };
}
