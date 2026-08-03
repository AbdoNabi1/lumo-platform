import type { Principal } from "@platform/contracts";
import type { PromotionsController } from "@platform/promotions";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface PromotionsAdminControllerDeps {
  readonly promotions: PromotionsController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof PromotionsController> = Parameters<PromotionsController[M]>[0];

/**
 * Exposes the Promotions context through the admin HTTP transport. Pure delegation — every action authorizes
 * the acting principal first (RBAC seam, ADR-0007). Promotions only DETERMINES a discount (Pricing owns prices).
 */
export class PromotionsAdminController {
  private readonly promotions: PromotionsController;
  private readonly guard: AdminGuard;

  constructor(deps: PromotionsAdminControllerDeps) {
    this.promotions = deps.promotions;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof PromotionsController>(principal: Principal, permission: string, method: M, input: Param<M>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.promotions[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  create(p: Principal, i: Param<"create">): Promise<AdminResponse> {
    return this.guarded(p, "promotions:create", "create", i);
  }
  schedule(p: Principal, i: Param<"schedule">): Promise<AdminResponse> {
    return this.guarded(p, "promotions:schedule", "schedule", i);
  }
  advance(p: Principal, i: Param<"advance">): Promise<AdminResponse> {
    return this.guarded(p, "promotions:transition", "advance", i);
  }
  apply(p: Principal, i: Param<"apply">): Promise<AdminResponse> {
    return this.guarded(p, "promotions:apply", "apply", i);
  }
  evaluate(p: Principal, i: Param<"evaluate">): Promise<AdminResponse> {
    return this.guarded(p, "promotions:evaluate", "evaluate", i);
  }
}
