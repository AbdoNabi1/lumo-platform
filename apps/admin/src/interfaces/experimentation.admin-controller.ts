import type { Principal } from "@platform/contracts";
import type { ExperimentationController } from "@platform/experimentation";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface ExperimentationAdminControllerDeps {
  readonly experimentation: ExperimentationController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof ExperimentationController> = Parameters<ExperimentationController[M]>[0];

/**
 * Exposes the Experimentation context through the admin HTTP transport. Pure delegation — every action
 * authorizes the acting principal first (RBAC seam, ADR-0007). Owns analysis only; Feature Flags own rollout.
 */
export class ExperimentationAdminController {
  private readonly experimentation: ExperimentationController;
  private readonly guard: AdminGuard;

  constructor(deps: ExperimentationAdminControllerDeps) {
    this.experimentation = deps.experimentation;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof ExperimentationController>(principal: Principal, permission: string, method: M, input: Param<M>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.experimentation[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  create(p: Principal, i: Param<"create">): Promise<AdminResponse> {
    return this.guarded(p, "experimentation:create", "create", i);
  }
  advance(p: Principal, i: Param<"advance">): Promise<AdminResponse> {
    return this.guarded(p, "experimentation:transition", "advance", i);
  }
  recordResult(p: Principal, i: Param<"recordResult">): Promise<AdminResponse> {
    return this.guarded(p, "experimentation:record", "recordResult", i);
  }
  complete(p: Principal, i: Param<"complete">): Promise<AdminResponse> {
    return this.guarded(p, "experimentation:complete", "complete", i);
  }
}
