import type { Principal } from "@platform/contracts";
import type { ComponentsController } from "@platform/components";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface ComponentsAdminControllerDeps {
  readonly components: ComponentsController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof ComponentsController> = Parameters<ComponentsController[M]>[0];

/**
 * Exposes the Component Library through the admin HTTP transport. Pure delegation — every action authorizes the
 * acting principal first (RBAC seam, ADR-0007). Owns the schema-driven rendering contract only.
 */
export class ComponentsAdminController {
  private readonly components: ComponentsController;
  private readonly guard: AdminGuard;

  constructor(deps: ComponentsAdminControllerDeps) {
    this.components = deps.components;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof ComponentsController>(principal: Principal, permission: string, method: M, input: Param<M>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.components[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  defineComponent(p: Principal, i: Param<"defineComponent">): Promise<AdminResponse> {
    return this.guarded(p, "components:create", "defineComponent", i);
  }
  reviseComponent(p: Principal, i: Param<"reviseComponent">): Promise<AdminResponse> {
    return this.guarded(p, "components:revise", "reviseComponent", i);
  }
  advanceComponent(p: Principal, i: Param<"advanceComponent">): Promise<AdminResponse> {
    return this.guarded(p, "components:transition", "advanceComponent", i);
  }
}
