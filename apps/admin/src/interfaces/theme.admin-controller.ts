import type { Principal } from "@platform/contracts";
import type { ThemeController } from "@platform/theme";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface ThemeAdminControllerDeps {
  readonly theme: ThemeController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof ThemeController> = Parameters<ThemeController[M]>[0];

/**
 * Exposes the Theme System through the admin HTTP transport. Pure delegation — every action authorizes the acting
 * principal first (RBAC seam, ADR-0007). Owns appearance only (seeded from `@platform/design` tokens).
 */
export class ThemeAdminController {
  private readonly theme: ThemeController;
  private readonly guard: AdminGuard;

  constructor(deps: ThemeAdminControllerDeps) {
    this.theme = deps.theme;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof ThemeController>(principal: Principal, permission: string, method: M, input: Param<M>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.theme[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  createTheme(p: Principal, i: Param<"createTheme">): Promise<AdminResponse> {
    return this.guarded(p, "theme:create", "createTheme", i);
  }
  overrideTheme(p: Principal, i: Param<"overrideTheme">): Promise<AdminResponse> {
    return this.guarded(p, "theme:override", "overrideTheme", i);
  }
  advanceTheme(p: Principal, i: Param<"advanceTheme">): Promise<AdminResponse> {
    return this.guarded(p, "theme:transition", "advanceTheme", i);
  }
  rollbackTheme(p: Principal, i: Param<"rollbackTheme">): Promise<AdminResponse> {
    return this.guarded(p, "theme:rollback", "rollbackTheme", i);
  }
}
