import type { Principal } from "@platform/contracts";
import type { ExperienceController } from "@platform/experience";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface ExperienceAdminControllerDeps {
  readonly experience: ExperienceController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof ExperienceController> = Parameters<ExperienceController[M]>[0];

/**
 * Exposes the Experience Builder through the admin HTTP transport. Pure delegation — every action authorizes the
 * acting principal first (RBAC seam, ADR-0007). Owns layouts only; references Components/Content/Theme by ref.
 */
export class ExperienceAdminController {
  private readonly experience: ExperienceController;
  private readonly guard: AdminGuard;

  constructor(deps: ExperienceAdminControllerDeps) {
    this.experience = deps.experience;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof ExperienceController>(principal: Principal, permission: string, method: M, input: Param<M>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.experience[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  createExperience(p: Principal, i: Param<"createExperience">): Promise<AdminResponse> {
    return this.guarded(p, "experience:create", "createExperience", i);
  }
  editCanvas(p: Principal, i: Param<"editCanvas">): Promise<AdminResponse> {
    return this.guarded(p, "experience:edit", "editCanvas", i);
  }
  advanceExperience(p: Principal, i: Param<"advanceExperience">): Promise<AdminResponse> {
    return this.guarded(p, "experience:transition", "advanceExperience", i);
  }
  scheduleExperience(p: Principal, i: Param<"scheduleExperience">): Promise<AdminResponse> {
    return this.guarded(p, "experience:schedule", "scheduleExperience", i);
  }
  rollbackExperience(p: Principal, i: Param<"rollbackExperience">): Promise<AdminResponse> {
    return this.guarded(p, "experience:rollback", "rollbackExperience", i);
  }
}
