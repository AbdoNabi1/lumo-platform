import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Authenticator, Cache, IdempotencyKeyStore, RateLimiter } from "@platform/contracts";
import { HealthRegistry } from "@platform/health";
import {
  createHttpServer,
  headerTenantResolver,
  registerRoutes,
  type HttpMetricsSink,
  type HttpServerDeps,
  type PermissionGuard,
  type RouteDefinition,
} from "@platform/http";
import type { FastifyInstance } from "fastify";
import { logger } from "@platform/utils";
import { AllowAllAccessControl } from "../infrastructure/allow-all-access-control";
import { InMemoryAuditTrail } from "../infrastructure/in-memory-audit-trail";
import { AdminGuard } from "../interfaces/admin-guard";
import { wireAdmin, type AdminWiringDeps } from "../composition";
import { adminRoutes } from "./admin-routes";

const FROZEN_PROTOTYPE_PATH = fileURLToPath(
  new URL("../../prototype/admin-dashboard.frozen.html", import.meta.url),
);

export interface AdminHttpDeps extends AdminWiringDeps {
  readonly authenticator: Authenticator;
  readonly rateLimiter: RateLimiter;
  readonly idempotencyKeys: IdempotencyKeyStore;
  readonly responseCache: Cache;
  readonly health?: HealthRegistry;
  /** Optional metrics sink (F5); when present, HTTP requests are counted and exposed at `/metrics`. */
  readonly metrics?: HttpMetricsSink;
  /**
   * Optional authorization guard override (P2.0.2). Absent ⇒ the default `AdminGuard` (RBAC over
   * `AccessControl`/Keto) is the enforcement point. Present ⇒ the injected guard (the runtime supplies
   * `SecurityPermissionGuard` when `SECURITY_ZERO_TRUST_ENFORCEMENT=on`). Exactly one guard is mounted.
   */
  readonly guard?: PermissionGuard;
  /**
   * Additional routes the caller supplies, run through the exact same pipeline (auth/tenant/guard/
   * rate-limit/idempotency) as every admin route (Phase 9 hardening). Lets a context whose
   * production wiring lives outside `apps/admin`'s composition (e.g. `apps/runtime`'s Tracking
   * runtime, which owns its own Prisma adapter per ADR-0032's browser-safety boundary) still mount
   * through the ONE HTTP surface instead of standing up a parallel server.
   */
  readonly extraRoutes?: readonly RouteDefinition[];
}

/**
 * The admin API composition root (Sprint 2.6): wires the Phase-1 admin facade behind the
 * production HTTP transport. `AdminGuard` (ADR-0007/0009) IS the transport's permission guard —
 * one policy engine, injected structurally (packages never import apps). Tenant resolution is
 * header-based for this internal surface (behind authentication); the storefront tier resolves
 * by domain (doc 25 §3). In production the composition receives Ory/Redis adapters; tests
 * inject fakes — the transport cannot tell the difference, which is the point.
 */
export async function createAdminHttpApi(deps: AdminHttpDeps): Promise<FastifyInstance> {
  const admin = wireAdmin(deps);
  // P2.0.2: the runtime may inject the zero-trust `SecurityPermissionGuard`; otherwise the default
  // `AdminGuard` (RBAC over AccessControl/Keto, ADR-0007/0009) remains the single enforcement point.
  const guard: PermissionGuard =
    deps.guard ??
    new AdminGuard({
      accessControl: deps.accessControl ?? new AllowAllAccessControl(),
      auditTrail: deps.auditTrail ?? new InMemoryAuditTrail(),
      clock: deps.clock,
    });

  const httpDeps: HttpServerDeps = {
    logger,
    idGenerator: deps.idGenerator,
    authenticator: deps.authenticator,
    guard,
    tenantResolvers: [headerTenantResolver],
    rateLimiter: deps.rateLimiter,
    rateLimit: { limit: 300, windowMs: 60_000 },
    idempotencyKeys: deps.idempotencyKeys,
    responseCache: deps.responseCache,
    health: deps.health ?? new HealthRegistry(),
    metrics: deps.metrics,
    api: {
      title: "Lumo Admin API",
      description: "Backoffice API over the Phase-1 admin facade (v1).",
    },
  };

  const app = createHttpServer(httpDeps);
  await registerRoutes(app, httpDeps, [...adminRoutes(admin), ...(deps.extraRoutes ?? [])]);
  registerFrozenAdminUi(app);
  await app.ready();
  return app;
}

/**
 * Serves the frozen admin UI prototype (`apps/admin/prototype/admin-dashboard.frozen.html`,
 * approved 2026-06-28 — byte-for-byte unchanged, never edit it here) as a static, unauthenticated
 * page at `/admin`, alongside the operational endpoints (`/healthz`/`/docs`/etc). This makes the
 * approved UI reference browser-reachable (Phase 8) without wiring it to live data or touching
 * its markup — it remains a visual reference, not a data-bound app.
 */
function registerFrozenAdminUi(app: FastifyInstance): void {
  const html = readFileSync(FROZEN_PROTOTYPE_PATH, "utf-8");
  app.get("/admin", async (_request, reply) => {
    void reply.type("text/html; charset=utf-8").send(html);
  });
}
