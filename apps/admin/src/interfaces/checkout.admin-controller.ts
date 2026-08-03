import type { CheckoutController } from "@platform/checkout";
import type { Principal } from "@platform/contracts";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface CheckoutAdminControllerDeps {
  readonly checkout: CheckoutController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof CheckoutController> = Parameters<CheckoutController[M]>[0];

/**
 * Exposes the Checkout orchestration context through the admin HTTP transport (the only transport built;
 * Checkout is storefront/saga-driven, so a storefront transport + the ADR-0012 saga supersede this later).
 * Pure delegation — every action authorizes the acting principal first (RBAC seam, ADR-0007).
 */
export class CheckoutAdminController {
  private readonly checkout: CheckoutController;
  private readonly guard: AdminGuard;

  constructor(deps: CheckoutAdminControllerDeps) {
    this.checkout = deps.checkout;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof CheckoutController>(
    principal: Principal,
    permission: string,
    method: M,
    input: Param<M>,
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.checkout[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  start(p: Principal, i: Param<"start">): Promise<AdminResponse> {
    return this.guarded(p, "checkout:start", "start", i);
  }
  setBilling(p: Principal, i: Param<"setBilling">): Promise<AdminResponse> {
    return this.guarded(p, "checkout:set_address", "setBilling", i);
  }
  setShipping(p: Principal, i: Param<"setShipping">): Promise<AdminResponse> {
    return this.guarded(p, "checkout:set_address", "setShipping", i);
  }
  selectShipping(p: Principal, i: Param<"selectShippingMethod">): Promise<AdminResponse> {
    return this.guarded(p, "checkout:select_shipping", "selectShippingMethod", i);
  }
  selectPayment(p: Principal, i: Param<"selectPaymentMethod">): Promise<AdminResponse> {
    return this.guarded(p, "checkout:select_payment", "selectPaymentMethod", i);
  }
  requestTax(p: Principal, i: Param<"requestTax">): Promise<AdminResponse> {
    return this.guarded(p, "checkout:request_tax", "requestTax", i);
  }
  requestShipping(p: Principal, i: Param<"requestShipping">): Promise<AdminResponse> {
    return this.guarded(p, "checkout:request_shipping", "requestShipping", i);
  }
  validate(p: Principal, i: Param<"validate">): Promise<AdminResponse> {
    return this.guarded(p, "checkout:validate", "validate", i);
  }
  validatePromo(p: Principal, i: Param<"validatePromo">): Promise<AdminResponse> {
    return this.guarded(p, "checkout:validate_promo", "validatePromo", i);
  }
  recalculate(p: Principal, i: Param<"recalculate">): Promise<AdminResponse> {
    return this.guarded(p, "checkout:recalculate", "recalculate", i);
  }
  lock(p: Principal, i: Param<"lock">): Promise<AdminResponse> {
    return this.guarded(p, "checkout:lock", "lock", i);
  }
  expire(p: Principal, i: Param<"expire">): Promise<AdminResponse> {
    return this.guarded(p, "checkout:expire", "expire", i);
  }
  orderDraft(p: Principal, i: Param<"orderDraft">): Promise<AdminResponse> {
    return this.guarded(p, "checkout:order_draft", "orderDraft", i);
  }
  paymentIntentRequest(p: Principal, i: Param<"paymentIntentRequest">): Promise<AdminResponse> {
    return this.guarded(p, "checkout:payment_intent", "paymentIntentRequest", i);
  }
  complete(p: Principal, i: Param<"complete">): Promise<AdminResponse> {
    return this.guarded(p, "checkout:complete", "complete", i);
  }
  fail(p: Principal, i: Param<"fail">): Promise<AdminResponse> {
    return this.guarded(p, "checkout:fail", "fail", i);
  }
}
