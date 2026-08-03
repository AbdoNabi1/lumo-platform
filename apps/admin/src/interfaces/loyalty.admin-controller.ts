import type { Principal } from "@platform/contracts";
import type { LoyaltyController } from "@platform/loyalty";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface LoyaltyAdminControllerDeps {
  readonly loyalty: LoyaltyController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof LoyaltyController> = Parameters<LoyaltyController[M]>[0];

/**
 * Exposes the Loyalty context through the admin HTTP transport. Pure delegation — every action authorizes the
 * acting principal first (RBAC seam, ADR-0007). Loyalty captures no payment; rewards never modify orders.
 */
export class LoyaltyAdminController {
  private readonly loyalty: LoyaltyController;
  private readonly guard: AdminGuard;

  constructor(deps: LoyaltyAdminControllerDeps) {
    this.loyalty = deps.loyalty;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof LoyaltyController>(principal: Principal, permission: string, method: M, input: Param<M>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.loyalty[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  open(p: Principal, i: Param<"open">): Promise<AdminResponse> {
    return this.guarded(p, "loyalty:open", "open", i);
  }
  earn(p: Principal, i: Param<"earn">): Promise<AdminResponse> {
    return this.guarded(p, "loyalty:earn", "earn", i);
  }
  spend(p: Principal, i: Param<"spend">): Promise<AdminResponse> {
    return this.guarded(p, "loyalty:spend", "spend", i);
  }
  redeem(p: Principal, i: Param<"redeem">): Promise<AdminResponse> {
    return this.guarded(p, "loyalty:redeem", "redeem", i);
  }
  advance(p: Principal, i: Param<"advance">): Promise<AdminResponse> {
    return this.guarded(p, "loyalty:transition", "advance", i);
  }
}
