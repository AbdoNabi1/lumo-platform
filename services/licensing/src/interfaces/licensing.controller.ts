import type { UsageRecord } from "@platform/usage";
import type {
  GrantCredit,
  GrantCreditInput,
  IssueInvoice,
  IssueInvoiceInput,
  MeterUsage,
  UpdateCredit,
  CreditActionInput,
  UpdateUsageCounter,
  UsageCounterActionInput,
} from "../application/billing.use-cases";
import type {
  AdvancePlan,
  AdvanceSubscription,
  AdvanceSubscriptionInput,
  ChangePlan,
  ChangePlanInput,
  CheckEntitlement,
  CheckEntitlementInput,
  ComparePlanVersions,
  ComparePlanVersionsInput,
  ClearFeatureOverride,
  ClearFeatureOverrideInput,
  CreatePlan,
  CreatePlanInput,
  EditPlanDraft,
  EditPlanDraftInput,
  PlanActionInput,
  PreviewRenewal,
  PreviewRenewalInput,
  RevokeMerchantCapability,
  RevokeMerchantCapabilityInput,
  SetFeatureOverride,
  SetFeatureOverrideInput,
  SetMerchantCapability,
  SetMerchantCapabilityInput,
  SetSubscriptionPolicy,
  SetSubscriptionPolicyInput,
  StartSubscription,
  StartSubscriptionInput,
} from "../application/licensing.use-cases";
import { type ControllerResponse, present } from "./presenter";

export interface LicensingControllerDeps {
  readonly createPlan: CreatePlan;
  readonly editPlanDraft: EditPlanDraft;
  readonly advancePlan: AdvancePlan;
  readonly comparePlanVersions: ComparePlanVersions;
  readonly startSubscription: StartSubscription;
  readonly advanceSubscription: AdvanceSubscription;
  readonly changePlan: ChangePlan;
  readonly setFeatureOverride: SetFeatureOverride;
  readonly clearFeatureOverride: ClearFeatureOverride;
  readonly setMerchantCapability: SetMerchantCapability;
  readonly revokeMerchantCapability: RevokeMerchantCapability;
  readonly setSubscriptionPolicy: SetSubscriptionPolicy;
  readonly previewRenewal: PreviewRenewal;
  readonly checkEntitlement: CheckEntitlement;
  readonly meterUsage: MeterUsage;
  readonly updateUsageCounter: UpdateUsageCounter;
  readonly issueInvoice: IssueInvoice;
  readonly grantCredit: GrantCredit;
  readonly updateCredit: UpdateCredit;
}

/** Framework-agnostic interface boundary for Licensing use-cases (no HTTP server). */
export class LicensingController {
  private readonly deps: LicensingControllerDeps;

  constructor(deps: LicensingControllerDeps) {
    this.deps = deps;
  }

  async createPlan(input: CreatePlanInput): Promise<ControllerResponse> {
    return present(await this.deps.createPlan.execute(input), 201);
  }
  async editPlanDraft(input: EditPlanDraftInput): Promise<ControllerResponse> {
    return present(await this.deps.editPlanDraft.execute(input), 200);
  }
  async advancePlan(input: PlanActionInput): Promise<ControllerResponse> {
    return present(await this.deps.advancePlan.execute(input), 200);
  }
  async comparePlanVersions(input: ComparePlanVersionsInput): Promise<ControllerResponse> {
    return present(await this.deps.comparePlanVersions.execute(input), 200);
  }
  async startSubscription(input: StartSubscriptionInput): Promise<ControllerResponse> {
    return present(await this.deps.startSubscription.execute(input), 201);
  }
  async advanceSubscription(input: AdvanceSubscriptionInput): Promise<ControllerResponse> {
    return present(await this.deps.advanceSubscription.execute(input), 200);
  }
  async changePlan(input: ChangePlanInput): Promise<ControllerResponse> {
    return present(await this.deps.changePlan.execute(input), 200);
  }
  async setFeatureOverride(input: SetFeatureOverrideInput): Promise<ControllerResponse> {
    return present(await this.deps.setFeatureOverride.execute(input), 200);
  }
  async clearFeatureOverride(input: ClearFeatureOverrideInput): Promise<ControllerResponse> {
    return present(await this.deps.clearFeatureOverride.execute(input), 200);
  }
  async setMerchantCapability(input: SetMerchantCapabilityInput): Promise<ControllerResponse> {
    return present(await this.deps.setMerchantCapability.execute(input), 200);
  }
  async revokeMerchantCapability(input: RevokeMerchantCapabilityInput): Promise<ControllerResponse> {
    return present(await this.deps.revokeMerchantCapability.execute(input), 200);
  }
  async setSubscriptionPolicy(input: SetSubscriptionPolicyInput): Promise<ControllerResponse> {
    return present(await this.deps.setSubscriptionPolicy.execute(input), 200);
  }
  async previewRenewal(input: PreviewRenewalInput): Promise<ControllerResponse> {
    return present(await this.deps.previewRenewal.execute(input), 200);
  }
  async checkEntitlement(input: CheckEntitlementInput): Promise<ControllerResponse> {
    return present(await this.deps.checkEntitlement.execute(input), 200);
  }
  /** Consumer entrypoint for the generic `platform.usage.recorded` contract (ADR-0018 §C). */
  async meterUsage(record: UsageRecord): Promise<ControllerResponse> {
    return present(await this.deps.meterUsage.execute(record), 200);
  }
  async updateUsageCounter(input: UsageCounterActionInput): Promise<ControllerResponse> {
    return present(await this.deps.updateUsageCounter.execute(input), 200);
  }
  async issueInvoice(input: IssueInvoiceInput): Promise<ControllerResponse> {
    return present(await this.deps.issueInvoice.execute(input), 201);
  }
  async grantCredit(input: GrantCreditInput): Promise<ControllerResponse> {
    return present(await this.deps.grantCredit.execute(input), 201);
  }
  async updateCredit(input: CreditActionInput): Promise<ControllerResponse> {
    return present(await this.deps.updateCredit.execute(input), 200);
  }
}
