import type { Principal } from "@platform/contracts";
import type { FulfillmentController } from "@platform/fulfillment";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface FulfillmentAdminControllerDeps {
  readonly fulfillment: FulfillmentController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof FulfillmentController> = Parameters<FulfillmentController[M]>[0];

/**
 * Exposes the Fulfillment context through the admin HTTP transport (the only transport built; the carrier
 * webhook receiver + the outbound port adapters are the worker's concern). Pure delegation — every action
 * authorizes the acting principal first (RBAC seam, ADR-0007). Fulfillment owns the fulfillment/shipment
 * lifecycle only: it never reserves/modifies inventory, modifies orders, captures payments, or calculates
 * prices/taxes/shipping costs.
 */
export class FulfillmentAdminController {
  private readonly fulfillment: FulfillmentController;
  private readonly guard: AdminGuard;

  constructor(deps: FulfillmentAdminControllerDeps) {
    this.fulfillment = deps.fulfillment;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof FulfillmentController>(
    principal: Principal,
    permission: string,
    method: M,
    input: Param<M>,
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.fulfillment[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  create(p: Principal, i: Param<"create">): Promise<AdminResponse> {
    return this.guarded(p, "fulfillment:create", "create", i);
  }
  advance(p: Principal, i: Param<"advance">): Promise<AdminResponse> {
    return this.guarded(p, "fulfillment:transition", "advance", i);
  }
  reserve(p: Principal, i: Param<"reserve">): Promise<AdminResponse> {
    return this.guarded(p, "fulfillment:reserve", "reserve", i);
  }
  createShipmentAction(p: Principal, i: Param<"createShipmentAction">): Promise<AdminResponse> {
    return this.guarded(p, "fulfillment:ship", "createShipmentAction", i);
  }
  webhook(p: Principal, i: Param<"webhook">): Promise<AdminResponse> {
    return this.guarded(p, "fulfillment:webhook", "webhook", i);
  }
}
