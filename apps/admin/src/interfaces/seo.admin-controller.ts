import type { Principal } from "@platform/contracts";
import type { SeoController } from "@platform/seo";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface SeoAdminControllerDeps {
  readonly seo: SeoController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof SeoController> = Parameters<SeoController[M]>[0];

/**
 * Exposes the SEO context through the admin HTTP transport. Pure delegation — every action authorizes the acting
 * principal first (RBAC seam, ADR-0007). Owns metadata only; consumes content by ref.
 */
export class SeoAdminController {
  private readonly seo: SeoController;
  private readonly guard: AdminGuard;

  constructor(deps: SeoAdminControllerDeps) {
    this.seo = deps.seo;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof SeoController>(principal: Principal, permission: string, method: M, input: Param<M>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.seo[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  createSeoProfile(p: Principal, i: Param<"createSeoProfile">): Promise<AdminResponse> {
    return this.guarded(p, "seo:profile", "createSeoProfile", i);
  }
  updateSeoProfile(p: Principal, i: Param<"updateSeoProfile">): Promise<AdminResponse> {
    return this.guarded(p, "seo:profile", "updateSeoProfile", i);
  }
  createRedirect(p: Principal, i: Param<"createRedirect">): Promise<AdminResponse> {
    return this.guarded(p, "seo:redirect", "createRedirect", i);
  }
  updateRedirect(p: Principal, i: Param<"updateRedirect">): Promise<AdminResponse> {
    return this.guarded(p, "seo:redirect", "updateRedirect", i);
  }
  generateSitemap(p: Principal, i: Param<"generateSitemap">): Promise<AdminResponse> {
    return this.guarded(p, "seo:sitemap", "generateSitemap", i);
  }
  updateRobotsPolicy(p: Principal, i: Param<"updateRobotsPolicy">): Promise<AdminResponse> {
    return this.guarded(p, "seo:robots", "updateRobotsPolicy", i);
  }
}
