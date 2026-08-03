import type { Principal } from "@platform/contracts";
import type { FeatureFlagsController } from "@platform/feature-flags-service";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface FeatureFlagsAdminControllerDeps {
  readonly featureFlags: FeatureFlagsController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof FeatureFlagsController> = Parameters<FeatureFlagsController[M]>[0];

/**
 * Exposes the Feature Flags context through the admin HTTP transport. Pure delegation — every action authorizes
 * the acting principal first (RBAC seam, ADR-0007). Owns rollout/targeting/kill switch; never owns experiments.
 */
export class FeatureFlagsAdminController {
  private readonly featureFlags: FeatureFlagsController;
  private readonly guard: AdminGuard;

  constructor(deps: FeatureFlagsAdminControllerDeps) {
    this.featureFlags = deps.featureFlags;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof FeatureFlagsController>(principal: Principal, permission: string, method: M, input: Param<M>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.featureFlags[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  create(p: Principal, i: Param<"create">): Promise<AdminResponse> {
    return this.guarded(p, "feature-flags:create", "create", i);
  }
  setEnvironment(p: Principal, i: Param<"setEnvironment">): Promise<AdminResponse> {
    return this.guarded(p, "feature-flags:configure", "setEnvironment", i);
  }
  addRule(p: Principal, i: Param<"addRule">): Promise<AdminResponse> {
    return this.guarded(p, "feature-flags:configure", "addRule", i);
  }
  advance(p: Principal, i: Param<"advance">): Promise<AdminResponse> {
    return this.guarded(p, "feature-flags:transition", "advance", i);
  }
  evaluate(p: Principal, i: Param<"evaluate">): Promise<AdminResponse> {
    return this.guarded(p, "feature-flags:evaluate", "evaluate", i);
  }
  list(p: Principal, i: Param<"list">): Promise<AdminResponse> {
    return this.guarded(p, "feature-flags:read", "list", i);
  }
}
