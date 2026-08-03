import type { Principal } from "@platform/contracts";
import type { LicensingController } from "@platform/licensing";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface LicensingAdminControllerDeps {
  readonly licensing: LicensingController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof LicensingController> = Parameters<LicensingController[M]>[0];

/**
 * Exposes the Licensing & Plans context through the admin HTTP transport. Pure delegation — every action authorizes
 * the acting principal first (RBAC seam, ADR-0007). `meterUsage` is a system consumer entrypoint (not exposed here).
 */
export class LicensingAdminController {
  private readonly licensing: LicensingController;
  private readonly guard: AdminGuard;

  constructor(deps: LicensingAdminControllerDeps) {
    this.licensing = deps.licensing;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof LicensingController>(principal: Principal, permission: string, method: M, input: Param<M>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.licensing[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  createPlan(p: Principal, i: Param<"createPlan">): Promise<AdminResponse> {
    return this.guarded(p, "plans:manage", "createPlan", i);
  }
  editPlanDraft(p: Principal, i: Param<"editPlanDraft">): Promise<AdminResponse> {
    return this.guarded(p, "plans:manage", "editPlanDraft", i);
  }
  advancePlan(p: Principal, i: Param<"advancePlan">): Promise<AdminResponse> {
    return this.guarded(p, "plans:manage", "advancePlan", i);
  }
  comparePlanVersions(p: Principal, i: Param<"comparePlanVersions">): Promise<AdminResponse> {
    return this.guarded(p, "plans:read", "comparePlanVersions", i);
  }
  startSubscription(p: Principal, i: Param<"startSubscription">): Promise<AdminResponse> {
    return this.guarded(p, "billing:manage", "startSubscription", i);
  }
  advanceSubscription(p: Principal, i: Param<"advanceSubscription">): Promise<AdminResponse> {
    return this.guarded(p, "billing:manage", "advanceSubscription", i);
  }
  changePlan(p: Principal, i: Param<"changePlan">): Promise<AdminResponse> {
    return this.guarded(p, "billing:manage", "changePlan", i);
  }
  setFeatureOverride(p: Principal, i: Param<"setFeatureOverride">): Promise<AdminResponse> {
    return this.guarded(p, "features:override", "setFeatureOverride", i);
  }
  clearFeatureOverride(p: Principal, i: Param<"clearFeatureOverride">): Promise<AdminResponse> {
    return this.guarded(p, "features:override", "clearFeatureOverride", i);
  }
  setMerchantCapability(p: Principal, i: Param<"setMerchantCapability">): Promise<AdminResponse> {
    return this.guarded(p, "features:override", "setMerchantCapability", i);
  }
  revokeMerchantCapability(p: Principal, i: Param<"revokeMerchantCapability">): Promise<AdminResponse> {
    return this.guarded(p, "features:override", "revokeMerchantCapability", i);
  }
  setSubscriptionPolicy(p: Principal, i: Param<"setSubscriptionPolicy">): Promise<AdminResponse> {
    return this.guarded(p, "billing:manage", "setSubscriptionPolicy", i);
  }
  previewRenewal(p: Principal, i: Param<"previewRenewal">): Promise<AdminResponse> {
    return this.guarded(p, "billing:read", "previewRenewal", i);
  }
  checkEntitlement(p: Principal, i: Param<"checkEntitlement">): Promise<AdminResponse> {
    return this.guarded(p, "features:read", "checkEntitlement", i);
  }
  updateUsageCounter(p: Principal, i: Param<"updateUsageCounter">): Promise<AdminResponse> {
    return this.guarded(p, "usage:manage", "updateUsageCounter", i);
  }
  issueInvoice(p: Principal, i: Param<"issueInvoice">): Promise<AdminResponse> {
    return this.guarded(p, "billing:manage", "issueInvoice", i);
  }
  grantCredit(p: Principal, i: Param<"grantCredit">): Promise<AdminResponse> {
    return this.guarded(p, "billing:credits", "grantCredit", i);
  }
  updateCredit(p: Principal, i: Param<"updateCredit">): Promise<AdminResponse> {
    return this.guarded(p, "billing:credits", "updateCredit", i);
  }
}
