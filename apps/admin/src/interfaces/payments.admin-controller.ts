import type { Principal } from "@platform/contracts";
import type { PaymentController } from "@platform/payments";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface PaymentsAdminControllerDeps {
  readonly payments: PaymentController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof PaymentController> = Parameters<PaymentController[M]>[0];

/**
 * Exposes the Payments context through the admin HTTP transport (the only transport built; the PSP webhook
 * receiver + the ADR-0012 saga are the worker's concern). Pure delegation — every action authorizes the
 * acting principal first (RBAC seam, ADR-0007). Payments owns the payment lifecycle only.
 */
export class PaymentsAdminController {
  private readonly payments: PaymentController;
  private readonly guard: AdminGuard;

  constructor(deps: PaymentsAdminControllerDeps) {
    this.payments = deps.payments;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof PaymentController>(
    principal: Principal,
    permission: string,
    method: M,
    input: Param<M>,
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.payments[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  create(p: Principal, i: Param<"create">): Promise<AdminResponse> {
    return this.guarded(p, "payments:create", "create", i);
  }
  advance(p: Principal, i: Param<"advance">): Promise<AdminResponse> {
    return this.guarded(p, "payments:transition", "advance", i);
  }
  captureIntent(p: Principal, i: Param<"captureIntent">): Promise<AdminResponse> {
    return this.guarded(p, "payments:capture", "captureIntent", i);
  }
  refundIntent(p: Principal, i: Param<"refundIntent">): Promise<AdminResponse> {
    return this.guarded(p, "payments:refund", "refundIntent", i);
  }
  webhook(p: Principal, i: Param<"webhook">): Promise<AdminResponse> {
    return this.guarded(p, "payments:webhook", "webhook", i);
  }
}
