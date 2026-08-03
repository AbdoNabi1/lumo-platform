import type { Principal } from "@platform/contracts";
import type { SecurityController } from "@platform/security";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface SecurityAdminControllerDeps {
  readonly security: SecurityController;
  readonly guard: AdminGuard;
}

type ReadMethod =
  | "identityOverview"
  | "permissionExplorer"
  | "auditExplorer"
  | "securityDashboard"
  | "deviceExplorer"
  | "machineIdentityExplorer"
  | "registryExplorer"
  | "incidentExplorer"
  | "trustCenter"
  | "securityAnalytics"
  | "sessionExplorer"
  | "policyExplorer"
  | "riskExplorer"
  | "secretExplorer"
  | "aiGovernanceExplorer";

/**
 * Exposes the Security context's **read side only** (the Platform Console read models, Part 10 —
 * `SecurityConsoleReadModels`, already fully built and already passthrough-exposed on
 * `SecurityController`) through the admin HTTP transport. This context had zero HTTP exposure at
 * all before Phase 8.1 — pure delegation, no new read logic. Every command use-case (register
 * principal, issue credential, define role/policy, sessions, incidents, ...) stays unexposed here;
 * out of scope for this gap-only read pass (a dedicated Security admin/SOC screen is future work).
 */
export class SecurityAdminController {
  private readonly security: SecurityController;
  private readonly guard: AdminGuard;

  constructor(deps: SecurityAdminControllerDeps) {
    this.security = deps.security;
    this.guard = deps.guard;
  }

  private async guarded<M extends ReadMethod>(
    principal: Principal,
    method: M,
    ...args: Parameters<SecurityController[M]>
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "security:read");
    if (denied) return denied;
    const result = await (this.security[method] as (...a: typeof args) => Promise<unknown>)(...args);
    return { status: 200, body: result };
  }

  identityOverview(p: Principal) {
    return this.guarded(p, "identityOverview");
  }
  permissionExplorer(p: Principal) {
    return this.guarded(p, "permissionExplorer");
  }
  auditExplorer(p: Principal, tenantRef: string | null) {
    return this.guarded(p, "auditExplorer", tenantRef);
  }
  securityDashboard(p: Principal, tenantRef: string | null) {
    return this.guarded(p, "securityDashboard", tenantRef);
  }
  deviceExplorer(p: Principal) {
    return this.guarded(p, "deviceExplorer");
  }
  machineIdentityExplorer(p: Principal) {
    return this.guarded(p, "machineIdentityExplorer");
  }
  registryExplorer(p: Principal) {
    return this.guarded(p, "registryExplorer");
  }
  incidentExplorer(p: Principal) {
    return this.guarded(p, "incidentExplorer");
  }
  trustCenter(p: Principal, tenantRef: string | null) {
    return this.guarded(p, "trustCenter", tenantRef);
  }
  securityAnalytics(p: Principal) {
    return this.guarded(p, "securityAnalytics");
  }
  sessionExplorer(p: Principal) {
    return this.guarded(p, "sessionExplorer");
  }
  policyExplorer(p: Principal) {
    return this.guarded(p, "policyExplorer");
  }
  riskExplorer(p: Principal) {
    return this.guarded(p, "riskExplorer");
  }
  secretExplorer(p: Principal) {
    return this.guarded(p, "secretExplorer");
  }
  aiGovernanceExplorer(p: Principal) {
    return this.guarded(p, "aiGovernanceExplorer");
  }
}
