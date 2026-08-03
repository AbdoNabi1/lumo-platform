import type { Principal } from "@platform/contracts";
import type { PagesController } from "@platform/pages";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface PagesAdminControllerDeps {
  readonly pages: PagesController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof PagesController> = Parameters<PagesController[M]>[0];

/**
 * Exposes the Dynamic Pages context through the admin HTTP transport. Pure delegation — every action authorizes
 * the acting principal first (RBAC seam, ADR-0007). Owns routing + templates only; binds Experience/SEO/Theme by ref.
 */
export class PagesAdminController {
  private readonly pages: PagesController;
  private readonly guard: AdminGuard;

  constructor(deps: PagesAdminControllerDeps) {
    this.pages = deps.pages;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof PagesController>(principal: Principal, permission: string, method: M, input: Param<M>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.pages[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  createPage(p: Principal, i: Param<"createPage">): Promise<AdminResponse> {
    return this.guarded(p, "pages:create", "createPage", i);
  }
  configurePage(p: Principal, i: Param<"configurePage">): Promise<AdminResponse> {
    return this.guarded(p, "pages:configure", "configurePage", i);
  }
  advancePage(p: Principal, i: Param<"advancePage">): Promise<AdminResponse> {
    return this.guarded(p, "pages:transition", "advancePage", i);
  }
  createTemplate(p: Principal, i: Param<"createTemplate">): Promise<AdminResponse> {
    return this.guarded(p, "pages:template", "createTemplate", i);
  }
}
