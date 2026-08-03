import type { Principal } from "@platform/contracts";
import type { ShippingController } from "@platform/shipping";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface ShippingAdminControllerDeps {
  readonly shipping: ShippingController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof ShippingController> = Parameters<ShippingController[M]>[0];

/**
 * Exposes the Shipping context through the admin HTTP transport (the only transport built; the carrier webhook
 * receiver + the outbound port adapters are the worker's concern). Pure delegation — every action authorizes
 * the acting principal first (RBAC seam, ADR-0007). Shipping owns the carrier shipment lifecycle only: it never
 * modifies orders/fulfillment, moves stock, captures payments, or calculates prices/taxes/checkout totals.
 */
export class ShippingAdminController {
  private readonly shipping: ShippingController;
  private readonly guard: AdminGuard;

  constructor(deps: ShippingAdminControllerDeps) {
    this.shipping = deps.shipping;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof ShippingController>(
    principal: Principal,
    permission: string,
    method: M,
    input: Param<M>,
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.shipping[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  create(p: Principal, i: Param<"create">): Promise<AdminResponse> {
    return this.guarded(p, "shipping:create", "create", i);
  }
  advance(p: Principal, i: Param<"advance">): Promise<AdminResponse> {
    return this.guarded(p, "shipping:transition", "advance", i);
  }
  createLabel(p: Principal, i: Param<"createLabelAction">): Promise<AdminResponse> {
    return this.guarded(p, "shipping:label", "createLabelAction", i);
  }
  voidLabel(p: Principal, i: Param<"voidLabelAction">): Promise<AdminResponse> {
    return this.guarded(p, "shipping:void_label", "voidLabelAction", i);
  }
  track(p: Principal, i: Param<"track">): Promise<AdminResponse> {
    return this.guarded(p, "shipping:track", "track", i);
  }
  retry(p: Principal, i: Param<"retry">): Promise<AdminResponse> {
    return this.guarded(p, "shipping:retry", "retry", i);
  }
  webhook(p: Principal, i: Param<"webhook">): Promise<AdminResponse> {
    return this.guarded(p, "shipping:webhook", "webhook", i);
  }
}
