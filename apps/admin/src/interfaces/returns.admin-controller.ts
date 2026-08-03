import type { Principal } from "@platform/contracts";
import type { ReturnsController } from "@platform/returns";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface ReturnsAdminControllerDeps {
  readonly returns: ReturnsController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof ReturnsController> = Parameters<ReturnsController[M]>[0];

/**
 * Exposes the Returns context through the admin HTTP transport (the only transport built; the warehouse
 * callback receiver + the outbound port adapters are the worker's concern). Pure delegation — every action
 * authorizes the acting principal first (RBAC seam, ADR-0007). Returns owns the RMA lifecycle only: it never
 * captures refunds, moves stock, modifies orders/shipments/fulfillment, or calculates prices/taxes.
 */
export class ReturnsAdminController {
  private readonly returns: ReturnsController;
  private readonly guard: AdminGuard;

  constructor(deps: ReturnsAdminControllerDeps) {
    this.returns = deps.returns;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof ReturnsController>(
    principal: Principal,
    permission: string,
    method: M,
    input: Param<M>,
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.returns[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  create(p: Principal, i: Param<"create">): Promise<AdminResponse> {
    return this.guarded(p, "returns:create", "create", i);
  }
  decide(p: Principal, i: Param<"decide">): Promise<AdminResponse> {
    return this.guarded(p, "returns:approve", "decide", i);
  }
  generateRma(p: Principal, i: Param<"generateRma">): Promise<AdminResponse> {
    return this.guarded(p, "returns:rma", "generateRma", i);
  }
  receivePackage(p: Principal, i: Param<"receivePackage">): Promise<AdminResponse> {
    return this.guarded(p, "returns:receive", "receivePackage", i);
  }
  inspect(p: Principal, i: Param<"inspect">): Promise<AdminResponse> {
    return this.guarded(p, "returns:inspect", "inspect", i);
  }
  accept(p: Principal, i: Param<"accept">): Promise<AdminResponse> {
    return this.guarded(p, "returns:accept", "accept", i);
  }
  advance(p: Principal, i: Param<"advance">): Promise<AdminResponse> {
    return this.guarded(p, "returns:transition", "advance", i);
  }
  resolve(p: Principal, i: Param<"resolve">): Promise<AdminResponse> {
    return this.guarded(p, "returns:resolve", "resolve", i);
  }
}
