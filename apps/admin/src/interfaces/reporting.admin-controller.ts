import type { Principal } from "@platform/contracts";
import type { ReportingController } from "@platform/reporting";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface ReportingAdminControllerDeps {
  readonly reporting: ReportingController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof ReportingController> = Parameters<ReportingController[M]>[0];

/**
 * Exposes the Reporting (Analytics Platform) context through the admin HTTP transport. Pure delegation — every
 * action authorizes the acting principal first (RBAC seam, ADR-0007). Consumes events only; owns no business entities.
 */
export class ReportingAdminController {
  private readonly reporting: ReportingController;
  private readonly guard: AdminGuard;

  constructor(deps: ReportingAdminControllerDeps) {
    this.reporting = deps.reporting;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof ReportingController>(principal: Principal, permission: string, method: M, input: Param<M>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.reporting[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  createReport(p: Principal, i: Param<"createReport">): Promise<AdminResponse> {
    return this.guarded(p, "reporting:create", "createReport", i);
  }
  advanceReport(p: Principal, i: Param<"advanceReport">): Promise<AdminResponse> {
    return this.guarded(p, "reporting:transition", "advanceReport", i);
  }
  scheduleReport(p: Principal, i: Param<"scheduleReport">): Promise<AdminResponse> {
    return this.guarded(p, "reporting:schedule", "scheduleReport", i);
  }
  generateReport(p: Principal, i: Param<"generateReport">): Promise<AdminResponse> {
    return this.guarded(p, "reporting:generate", "generateReport", i);
  }
  createDashboard(p: Principal, i: Param<"createDashboard">): Promise<AdminResponse> {
    return this.guarded(p, "reporting:dashboard", "createDashboard", i);
  }
  addTile(p: Principal, i: Param<"addTile">): Promise<AdminResponse> {
    return this.guarded(p, "reporting:dashboard", "addTile", i);
  }
}
