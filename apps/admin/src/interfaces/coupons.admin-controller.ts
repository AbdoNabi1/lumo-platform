import type { Principal } from "@platform/contracts";
import type { CouponsController } from "@platform/coupons";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface CouponsAdminControllerDeps {
  readonly coupons: CouponsController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof CouponsController> = Parameters<CouponsController[M]>[0];

/**
 * Exposes the Coupons context through the admin HTTP transport. Pure delegation — every action authorizes the
 * acting principal first (RBAC seam, ADR-0007). Coupons only AUTHORIZE a promotion (they compute no discount).
 */
export class CouponsAdminController {
  private readonly coupons: CouponsController;
  private readonly guard: AdminGuard;

  constructor(deps: CouponsAdminControllerDeps) {
    this.coupons = deps.coupons;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof CouponsController>(principal: Principal, permission: string, method: M, input: Param<M>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.coupons[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  issue(p: Principal, i: Param<"issue">): Promise<AdminResponse> {
    return this.guarded(p, "coupons:issue", "issue", i);
  }
  redeem(p: Principal, i: Param<"redeem">): Promise<AdminResponse> {
    return this.guarded(p, "coupons:redeem", "redeem", i);
  }
  advance(p: Principal, i: Param<"advance">): Promise<AdminResponse> {
    return this.guarded(p, "coupons:transition", "advance", i);
  }
}
