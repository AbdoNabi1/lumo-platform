import type { Principal } from "@platform/contracts";
import type { LocalizationController } from "@platform/localization";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface LocalizationAdminControllerDeps {
  readonly localization: LocalizationController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof LocalizationController> = Parameters<LocalizationController[M]>[0];

/**
 * Exposes the Localization context through the admin HTTP transport. Pure delegation — every action authorizes the
 * acting principal first (RBAC seam, ADR-0007). Owns translations; other contexts reference them by ref.
 */
export class LocalizationAdminController {
  private readonly localization: LocalizationController;
  private readonly guard: AdminGuard;

  constructor(deps: LocalizationAdminControllerDeps) {
    this.localization = deps.localization;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof LocalizationController>(principal: Principal, permission: string, method: M, input: Param<M>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.localization[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  registerLocale(p: Principal, i: Param<"registerLocale">): Promise<AdminResponse> {
    return this.guarded(p, "localization:locale", "registerLocale", i);
  }
  updateLocale(p: Principal, i: Param<"updateLocale">): Promise<AdminResponse> {
    return this.guarded(p, "localization:locale", "updateLocale", i);
  }
  createTranslationSet(p: Principal, i: Param<"createTranslationSet">): Promise<AdminResponse> {
    return this.guarded(p, "localization:set", "createTranslationSet", i);
  }
  upsertTranslation(p: Principal, i: Param<"upsertTranslation">): Promise<AdminResponse> {
    return this.guarded(p, "localization:translate", "upsertTranslation", i);
  }
  advanceTranslation(p: Principal, i: Param<"advanceTranslation">): Promise<AdminResponse> {
    return this.guarded(p, "localization:translate", "advanceTranslation", i);
  }
  setFallbackChain(p: Principal, i: Param<"setFallbackChain">): Promise<AdminResponse> {
    return this.guarded(p, "localization:set", "setFallbackChain", i);
  }
  publishTranslationSet(p: Principal, i: Param<"publishTranslationSet">): Promise<AdminResponse> {
    return this.guarded(p, "localization:publish", "publishTranslationSet", i);
  }
}
