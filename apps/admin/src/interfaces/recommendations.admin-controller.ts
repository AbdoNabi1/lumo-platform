import type { Principal } from "@platform/contracts";
import type { RecommendationsController } from "@platform/recommendations";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface RecommendationsAdminControllerDeps {
  readonly recommendations: RecommendationsController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof RecommendationsController> = Parameters<RecommendationsController[M]>[0];

/**
 * Exposes the Recommendations context through the admin HTTP transport. Pure delegation — every action
 * authorizes the acting principal first (RBAC seam, ADR-0007). Recommendations owns no products (relationships
 * over the shared index only).
 */
export class RecommendationsAdminController {
  private readonly recommendations: RecommendationsController;
  private readonly guard: AdminGuard;

  constructor(deps: RecommendationsAdminControllerDeps) {
    this.recommendations = deps.recommendations;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof RecommendationsController>(principal: Principal, permission: string, method: M, input: Param<M>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.recommendations[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  create(p: Principal, i: Param<"create">): Promise<AdminResponse> {
    return this.guarded(p, "recommendations:create", "create", i);
  }
  advance(p: Principal, i: Param<"advance">): Promise<AdminResponse> {
    return this.guarded(p, "recommendations:transition", "advance", i);
  }
  generate(p: Principal, i: Param<"generate">): Promise<AdminResponse> {
    return this.guarded(p, "recommendations:generate", "generate", i);
  }
  clear(p: Principal, i: Param<"clear">): Promise<AdminResponse> {
    return this.guarded(p, "recommendations:clear", "clear", i);
  }
}
