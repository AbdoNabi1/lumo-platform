import type { Principal } from "@platform/contracts";
import type { TenancyController } from "@platform/tenancy";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface TenancyAdminControllerDeps {
  readonly tenancy: TenancyController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof TenancyController> = Parameters<TenancyController[M]>[0];

/**
 * Exposes the Tenancy context through the admin HTTP transport. Pure delegation — every action authorizes the
 * acting principal first (RBAC seam, ADR-0007). Suspend/activate are Operations-Center actions (auditable).
 */
export class TenancyAdminController {
  private readonly tenancy: TenancyController;
  private readonly guard: AdminGuard;

  constructor(deps: TenancyAdminControllerDeps) {
    this.tenancy = deps.tenancy;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof TenancyController>(principal: Principal, permission: string, method: M, input: Param<M>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.tenancy[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  registerTenant(p: Principal, i: Param<"registerTenant">): Promise<AdminResponse> {
    return this.guarded(p, "tenancy:create", "registerTenant", i);
  }
  advanceTenant(p: Principal, i: Param<"advanceTenant">): Promise<AdminResponse> {
    return this.guarded(p, "tenancy:transition", "advanceTenant", i);
  }
  rebrandTenant(p: Principal, i: Param<"rebrandTenant">): Promise<AdminResponse> {
    return this.guarded(p, "tenancy:brand", "rebrandTenant", i);
  }
  linkSubscription(p: Principal, i: Param<"linkSubscription">): Promise<AdminResponse> {
    return this.guarded(p, "tenancy:subscription", "linkSubscription", i);
  }
  createWorkspace(p: Principal, i: Param<"createWorkspace">): Promise<AdminResponse> {
    return this.guarded(p, "tenancy:workspace", "createWorkspace", i);
  }
  configureWorkspace(p: Principal, i: Param<"configureWorkspace">): Promise<AdminResponse> {
    return this.guarded(p, "tenancy:workspace", "configureWorkspace", i);
  }
  archiveWorkspace(p: Principal, i: Param<"archiveWorkspace">): Promise<AdminResponse> {
    return this.guarded(p, "tenancy:workspace", "archiveWorkspace", i);
  }
}
