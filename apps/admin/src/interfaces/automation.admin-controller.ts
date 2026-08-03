import type { Principal } from "@platform/contracts";
import type { AutomationController } from "@platform/automation";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface AutomationAdminControllerDeps {
  readonly automation: AutomationController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof AutomationController> = Parameters<AutomationController[M]>[0];

/**
 * Exposes the Automation context through the admin HTTP transport. Pure delegation — every action authorizes
 * the acting principal first (RBAC seam, ADR-0007). Orchestrates only; owns no business entities.
 */
export class AutomationAdminController {
  private readonly automation: AutomationController;
  private readonly guard: AdminGuard;

  constructor(deps: AutomationAdminControllerDeps) {
    this.automation = deps.automation;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof AutomationController>(principal: Principal, permission: string, method: M, input: Param<M>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.automation[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  create(p: Principal, i: Param<"create">): Promise<AdminResponse> {
    return this.guarded(p, "automation:create", "create", i);
  }
  advance(p: Principal, i: Param<"advance">): Promise<AdminResponse> {
    return this.guarded(p, "automation:transition", "advance", i);
  }
  run(p: Principal, i: Param<"run">): Promise<AdminResponse> {
    return this.guarded(p, "automation:run", "run", i);
  }
}
