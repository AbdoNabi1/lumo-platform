import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, BusinessRuleError, NotFoundError } from "@platform/utils";
import { EntitlementResolver, type EntitlementSource } from "../domain/entitlement-resolver";
import { MerchantCapabilities, isCapabilitySource, type CapabilitySource } from "../domain/merchant-capabilities";
import { MerchantFeatureOverride, type OverrideEffect, type OverrideLevel } from "../domain/merchant-feature-override";
import { Plan, type PlanTier, type PlanVersionSpec } from "../domain/plan";
import { PlanSections } from "../domain/plan-sections";
import { PlanLimits, PlanPricing, type BillingCycle } from "../domain/value-objects/plan-spec";
import type { MerchantCapabilitiesRepository, MerchantFeatureOverrideRepository, PlanRepository, SubscriptionRepository } from "../domain/repositories";
import { Subscription } from "../domain/subscription";

export interface LicensingDeps {
  readonly plans: PlanRepository;
  readonly subscriptions: SubscriptionRepository;
  readonly overrides: MerchantFeatureOverrideRepository;
  readonly capabilities: MerchantCapabilitiesRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

const resolver = new EntitlementResolver();

interface RawSpec {
  readonly limits?: Readonly<Record<string, number>>;
  readonly featureEntitlements?: readonly string[];
  readonly pricing: { readonly basePriceMinor: number; readonly currency: string; readonly billingCycle?: BillingCycle; readonly trialDays?: number; readonly credits?: Readonly<Record<string, number>> };
}

function buildSpec(raw: RawSpec): Result<PlanVersionSpec, DomainError> {
  const limits = PlanLimits.create(raw.limits ?? {});
  if (!limits.ok) return err(limits.error);
  const pricing = PlanPricing.create(raw.pricing);
  if (!pricing.ok) return err(pricing.error);
  return ok({ limits: limits.value, featureEntitlements: raw.featureEntitlements ?? [], pricing: pricing.value });
}

export interface PlanOutput {
  readonly key: string;
  readonly tier: string;
  readonly publishedVersion: number | null;
  readonly versionCount: number;
  readonly hasDraft: boolean;
}

function presentPlan(plan: Plan): PlanOutput {
  return { key: plan.key, tier: plan.tier, publishedVersion: plan.publishedVersionNumber, versionCount: plan.versions.length, hasDraft: plan.draft() !== null };
}

export interface CreatePlanInput {
  readonly key: string;
  readonly name: string;
  readonly tier: PlanTier;
  readonly spec: RawSpec;
}

/** Creates a plan with an initial draft (v1); idempotent per key. */
export class CreatePlan implements UseCase<CreatePlanInput, PlanOutput, DomainError> {
  constructor(private readonly deps: LicensingDeps) {}
  async execute(input: CreatePlanInput): Promise<Result<PlanOutput, DomainError>> {
    const spec = buildSpec(input.spec);
    if (!spec.ok) return err(spec.error);
    return this.deps.unitOfWork.run<Result<PlanOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.plans.findByKey(input.key, tx);
      if (existing !== null) return ok(presentPlan(existing));
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let plan: Plan;
      try {
        plan = Plan.create(id, { key: input.key, name: input.name, tier: input.tier, spec: spec.value }, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.plans.save(plan, tx);
      return ok(presentPlan(plan));
    });
  }
}

async function withPlan(deps: LicensingDeps, key: string, apply: (p: Plan) => void): Promise<Result<PlanOutput, DomainError>> {
  return deps.unitOfWork.run<Result<PlanOutput, DomainError>>(async (tx) => {
    const plan = await deps.plans.findByKey(key, tx);
    if (plan === null) return err(new NotFoundError("Plan not found"));
    try {
      apply(plan);
    } catch (error) {
      if (isDomainError(error)) return err(error);
      throw error;
    }
    await deps.plans.save(plan, tx);
    return ok(presentPlan(plan));
  });
}

export interface EditPlanDraftInput {
  readonly key: string;
  readonly spec: Partial<RawSpec>;
}

/** Edits the plan's current draft (limits/entitlements/pricing). */
export class EditPlanDraft implements UseCase<EditPlanDraftInput, PlanOutput, DomainError> {
  constructor(private readonly deps: LicensingDeps) {}
  async execute(input: EditPlanDraftInput): Promise<Result<PlanOutput, DomainError>> {
    const patch: { limits?: PlanLimits; featureEntitlements?: readonly string[]; pricing?: PlanPricing } = {};
    if (input.spec.limits !== undefined) {
      const limits = PlanLimits.create(input.spec.limits);
      if (!limits.ok) return err(limits.error);
      patch.limits = limits.value;
    }
    if (input.spec.featureEntitlements !== undefined) patch.featureEntitlements = input.spec.featureEntitlements;
    if (input.spec.pricing !== undefined) {
      const pricing = PlanPricing.create(input.spec.pricing);
      if (!pricing.ok) return err(pricing.error);
      patch.pricing = pricing.value;
    }
    return withPlan(this.deps, input.key, (p) => p.editDraft(patch, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface PlanActionInput {
  readonly key: string;
  readonly to: "publish" | "schedule" | "clone" | "rollback" | "archive";
  readonly at?: string;
  readonly versionNumber?: number;
}

/** Runs a plan-version lifecycle action (publish/schedule/clone/rollback/archive). */
export class AdvancePlan implements UseCase<PlanActionInput, PlanOutput, DomainError> {
  constructor(private readonly deps: LicensingDeps) {}
  async execute(input: PlanActionInput): Promise<Result<PlanOutput, DomainError>> {
    return withPlan(this.deps, input.key, (p) => {
      const eventId = this.deps.idGenerator.generate();
      const now = this.deps.clock.now();
      if (input.to === "publish") p.publish(eventId, now);
      else if (input.to === "schedule") {
        const at = input.at !== undefined ? new Date(input.at) : new Date(NaN);
        if (Number.isNaN(at.getTime())) throw new BusinessRuleError("schedule requires a valid `at` date");
        p.schedulePublish(at, eventId, now);
      } else if (input.to === "clone") p.clone(input.versionNumber ?? null, eventId, now);
      else if (input.to === "rollback") {
        if (input.versionNumber === undefined) throw new BusinessRuleError("rollback requires a versionNumber");
        p.rollback(input.versionNumber, eventId, now);
      } else if (input.to === "archive") {
        if (input.versionNumber === undefined) throw new BusinessRuleError("archive requires a versionNumber");
        p.archive(input.versionNumber, eventId, now);
      } else throw new BusinessRuleError(`"${input.to as string}" is not a permitted plan action`);
    });
  }
}

export interface ComparePlanVersionsInput {
  readonly key: string;
  readonly a: number;
  readonly b: number;
}

/** Compares two plan versions section-by-section (plan builder diff; ADR-0018 addendum-2 §G). */
export class ComparePlanVersions implements UseCase<ComparePlanVersionsInput, { readonly key: string; readonly changedSections: readonly string[] }, DomainError> {
  constructor(private readonly deps: LicensingDeps) {}
  async execute(input: ComparePlanVersionsInput): Promise<Result<{ readonly key: string; readonly changedSections: readonly string[] }, DomainError>> {
    const plan = await this.deps.plans.findByKey(input.key);
    if (plan === null) return err(new NotFoundError("Plan not found"));
    const va = plan.versionAt(input.a);
    const vb = plan.versionAt(input.b);
    if (va === null || vb === null) return err(new NotFoundError("Plan version not found"));
    const diff = PlanSections.fromVersion(va).diff(PlanSections.fromVersion(vb));
    return ok({ key: plan.key, changedSections: diff.filter((d) => d.changed).map((d) => d.name) });
  }
}

export interface SubscriptionOutput {
  readonly tenantRef: string;
  readonly planKey: string;
  readonly planVersion: number;
  readonly state: string;
}

function presentSub(s: Subscription): SubscriptionOutput {
  return { tenantRef: s.tenantRef, planKey: s.planKey, planVersion: s.planVersionNumber, state: s.state };
}

export interface StartSubscriptionInput {
  readonly tenantRef: string;
  readonly planKey: string;
  readonly trial?: boolean;
}

/** Starts a tenant's subscription, pinning the plan's currently-published (immutable) version. Idempotent per tenant. */
export class StartSubscription implements UseCase<StartSubscriptionInput, SubscriptionOutput, DomainError> {
  constructor(private readonly deps: LicensingDeps) {}
  async execute(input: StartSubscriptionInput): Promise<Result<SubscriptionOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<SubscriptionOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.subscriptions.findByTenantRef(input.tenantRef, tx);
      if (existing !== null) return ok(presentSub(existing));
      const plan = await this.deps.plans.findByKey(input.planKey, tx);
      if (plan === null) return err(new NotFoundError("Plan not found"));
      const published = plan.publishedVersion();
      if (published === null) return err(new BusinessRuleError("Plan has no published version to subscribe to"));
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let sub: Subscription;
      try {
        sub = Subscription.start(id, { tenantRef: input.tenantRef, planKey: plan.key, planVersionNumber: published.versionNumber, trial: input.trial === true }, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.subscriptions.save(sub, tx);
      return ok(presentSub(sub));
    });
  }
}

async function withSub(deps: LicensingDeps, tenantRef: string, apply: (s: Subscription) => void | Promise<void>): Promise<Result<SubscriptionOutput, DomainError>> {
  return deps.unitOfWork.run<Result<SubscriptionOutput, DomainError>>(async (tx) => {
    const sub = await deps.subscriptions.findByTenantRef(tenantRef, tx);
    if (sub === null) return err(new NotFoundError("Subscription not found"));
    try {
      await apply(sub);
    } catch (error) {
      if (isDomainError(error)) return err(error);
      throw error;
    }
    await deps.subscriptions.save(sub, tx);
    return ok(presentSub(sub));
  });
}

export interface AdvanceSubscriptionInput {
  readonly tenantRef: string;
  readonly to: "activate" | "grace" | "expire" | "suspend" | "resume" | "cancel" | "pause";
  /** Optional cancellation reason (for `cancel`) or resume date (for `pause`). */
  readonly reason?: string;
  readonly resumeAt?: string;
}

/** Advances the subscription lifecycle (activate/grace/expire/suspend/resume/cancel/pause). */
export class AdvanceSubscription implements UseCase<AdvanceSubscriptionInput, SubscriptionOutput, DomainError> {
  constructor(private readonly deps: LicensingDeps) {}
  async execute(input: AdvanceSubscriptionInput): Promise<Result<SubscriptionOutput, DomainError>> {
    return withSub(this.deps, input.tenantRef, (s) => {
      const eventId = this.deps.idGenerator.generate();
      const now = this.deps.clock.now();
      if (input.to === "activate") s.activate(eventId, now);
      else if (input.to === "grace") s.enterGrace(eventId, now);
      else if (input.to === "expire") s.expire(eventId, now);
      else if (input.to === "suspend") s.suspend(eventId, now);
      else if (input.to === "resume") s.resume(eventId, now);
      else if (input.to === "cancel") s.cancel(eventId, now, input.reason);
      else if (input.to === "pause") s.pause(input.resumeAt !== undefined ? new Date(input.resumeAt) : null, eventId, now);
      else throw new BusinessRuleError(`"${input.to as string}" is not a permitted subscription transition`);
    });
  }
}

export interface SetSubscriptionPolicyInput {
  readonly tenantRef: string;
  readonly renewalSchedule?: string | null;
  readonly gracePeriodDays?: number | null;
  readonly retryPolicy?: string | null;
}

/** Sets a subscription's renewal schedule / grace period / retry policy (billing extension). */
export class SetSubscriptionPolicy implements UseCase<SetSubscriptionPolicyInput, SubscriptionOutput, DomainError> {
  constructor(private readonly deps: LicensingDeps) {}
  async execute(input: SetSubscriptionPolicyInput): Promise<Result<SubscriptionOutput, DomainError>> {
    return withSub(this.deps, input.tenantRef, (s) =>
      s.setPolicy({ ...(input.renewalSchedule !== undefined ? { renewalSchedule: input.renewalSchedule } : {}), ...(input.gracePeriodDays !== undefined ? { gracePeriodDays: input.gracePeriodDays } : {}), ...(input.retryPolicy !== undefined ? { retryPolicy: input.retryPolicy } : {}) }, this.deps.idGenerator.generate(), this.deps.clock.now()),
    );
  }
}

export interface PreviewRenewalInput {
  readonly tenantRef: string;
}

/** Read-only projection of a subscription's next renewal. */
export class PreviewRenewal implements UseCase<PreviewRenewalInput, { readonly nextChargeAt: string | null; readonly schedule: string | null; readonly paused: boolean }, DomainError> {
  constructor(private readonly deps: LicensingDeps) {}
  async execute(input: PreviewRenewalInput): Promise<Result<{ readonly nextChargeAt: string | null; readonly schedule: string | null; readonly paused: boolean }, DomainError>> {
    const sub = await this.deps.subscriptions.findByTenantRef(input.tenantRef);
    if (sub === null) return err(new NotFoundError("Subscription not found"));
    return ok(sub.renewalPreview());
  }
}

export interface ChangePlanInput {
  readonly tenantRef: string;
  readonly toPlanKey: string;
  readonly kind: "upgrade" | "downgrade";
}

/** Upgrades/downgrades a subscription — re-pins to the target plan's published version. */
export class ChangePlan implements UseCase<ChangePlanInput, SubscriptionOutput, DomainError> {
  constructor(private readonly deps: LicensingDeps) {}
  async execute(input: ChangePlanInput): Promise<Result<SubscriptionOutput, DomainError>> {
    return withSub(this.deps, input.tenantRef, async (s) => {
      const plan = await this.deps.plans.findByKey(input.toPlanKey);
      if (plan === null) throw new NotFoundError("Target plan not found");
      const published = plan.publishedVersion();
      if (published === null) throw new BusinessRuleError("Target plan has no published version");
      s.changePlan(input.kind, plan.key, published.versionNumber, this.deps.idGenerator.generate(), this.deps.clock.now());
    });
  }
}

export interface FeatureOverrideOutput {
  readonly key: string;
  readonly effect: string;
  readonly active: boolean;
}

export interface SetFeatureOverrideInput {
  readonly tenantRef: string;
  readonly featureKey: string;
  readonly level: OverrideLevel;
  readonly effect: OverrideEffect;
  readonly expiresAt?: string;
  readonly note?: string;
}

/** Sets a manual merchant/platform feature override (ADR-0018 addendum §D). */
export class SetFeatureOverride implements UseCase<SetFeatureOverrideInput, FeatureOverrideOutput, DomainError> {
  constructor(private readonly deps: LicensingDeps) {}
  async execute(input: SetFeatureOverrideInput): Promise<Result<FeatureOverrideOutput, DomainError>> {
    const expiresAt = input.expiresAt !== undefined ? new Date(input.expiresAt) : null;
    if (expiresAt !== null && Number.isNaN(expiresAt.getTime())) return err(new BusinessRuleError("Invalid expiresAt"));
    const key = `${input.tenantRef}:${input.featureKey}:${input.level}`;
    return this.deps.unitOfWork.run<Result<FeatureOverrideOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.overrides.findByKey(key, tx);
      const eventId = this.deps.idGenerator.generate();
      const now = this.deps.clock.now();
      let override: MerchantFeatureOverride;
      try {
        if (existing !== null) {
          existing.update(input.effect, expiresAt, input.note ?? "", eventId, now);
          override = existing;
        } else {
          override = MerchantFeatureOverride.set(UniqueEntityId.from(this.deps.idGenerator.generate()), { tenantRef: input.tenantRef, featureKey: input.featureKey, level: input.level, effect: input.effect, expiresAt, ...(input.note !== undefined ? { note: input.note } : {}) }, eventId, now);
        }
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.overrides.save(override, tx);
      return ok({ key: override.key, effect: override.effect, active: override.active });
    });
  }
}

export interface ClearFeatureOverrideInput {
  readonly tenantRef: string;
  readonly featureKey: string;
  readonly level: OverrideLevel;
}

/** Clears a feature override. */
export class ClearFeatureOverride implements UseCase<ClearFeatureOverrideInput, FeatureOverrideOutput, DomainError> {
  constructor(private readonly deps: LicensingDeps) {}
  async execute(input: ClearFeatureOverrideInput): Promise<Result<FeatureOverrideOutput, DomainError>> {
    const key = `${input.tenantRef}:${input.featureKey}:${input.level}`;
    return this.deps.unitOfWork.run<Result<FeatureOverrideOutput, DomainError>>(async (tx) => {
      const override = await this.deps.overrides.findByKey(key, tx);
      if (override === null) return err(new NotFoundError("Override not found"));
      try {
        override.clear(this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.overrides.save(override, tx);
      return ok({ key: override.key, effect: override.effect, active: override.active });
    });
  }
}

export interface CapabilityOutput {
  readonly key: string;
  readonly effect: string;
  readonly source: string;
  readonly active: boolean;
  readonly historyCount: number;
}

export interface SetMerchantCapabilityInput {
  readonly tenantRef: string;
  readonly featureKey: string;
  readonly effect: OverrideEffect;
  readonly source: CapabilitySource;
  readonly expiresAt?: string;
  readonly reason?: string;
  readonly notes?: string;
}

/** Grants/updates a merchant capability (the operational override layer; ADR-0018 addendum-2 §F). */
export class SetMerchantCapability implements UseCase<SetMerchantCapabilityInput, CapabilityOutput, DomainError> {
  constructor(private readonly deps: LicensingDeps) {}
  async execute(input: SetMerchantCapabilityInput): Promise<Result<CapabilityOutput, DomainError>> {
    if (!isCapabilitySource(input.source)) return err(new BusinessRuleError(`Unknown capability source "${input.source}"`));
    const expiresAt = input.expiresAt !== undefined ? new Date(input.expiresAt) : null;
    if (expiresAt !== null && Number.isNaN(expiresAt.getTime())) return err(new BusinessRuleError("Invalid expiresAt"));
    const key = `${input.tenantRef}:${input.featureKey}`;
    return this.deps.unitOfWork.run<Result<CapabilityOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.capabilities.findByKey(key, tx);
      const eventId = this.deps.idGenerator.generate();
      const now = this.deps.clock.now();
      let cap: MerchantCapabilities;
      try {
        if (existing !== null) {
          existing.regrant({ effect: input.effect, source: input.source, expiresAt, ...(input.reason !== undefined ? { reason: input.reason } : {}), ...(input.notes !== undefined ? { notes: input.notes } : {}) }, eventId, now);
          cap = existing;
        } else {
          cap = MerchantCapabilities.grant(UniqueEntityId.from(this.deps.idGenerator.generate()), { tenantRef: input.tenantRef, featureKey: input.featureKey, effect: input.effect, source: input.source, expiresAt, ...(input.reason !== undefined ? { reason: input.reason } : {}), ...(input.notes !== undefined ? { notes: input.notes } : {}) }, eventId, now);
        }
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.capabilities.save(cap, tx);
      return ok({ key: cap.key, effect: cap.effect, source: cap.source, active: cap.active, historyCount: cap.history.length });
    });
  }
}

export interface RevokeMerchantCapabilityInput {
  readonly tenantRef: string;
  readonly featureKey: string;
  readonly reason?: string;
}

/** Revokes a merchant capability. */
export class RevokeMerchantCapability implements UseCase<RevokeMerchantCapabilityInput, CapabilityOutput, DomainError> {
  constructor(private readonly deps: LicensingDeps) {}
  async execute(input: RevokeMerchantCapabilityInput): Promise<Result<CapabilityOutput, DomainError>> {
    const key = `${input.tenantRef}:${input.featureKey}`;
    return this.deps.unitOfWork.run<Result<CapabilityOutput, DomainError>>(async (tx) => {
      const cap = await this.deps.capabilities.findByKey(key, tx);
      if (cap === null) return err(new NotFoundError("Capability not found"));
      try {
        cap.revoke(input.reason ?? "", this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.capabilities.save(cap, tx);
      return ok({ key: cap.key, effect: cap.effect, source: cap.source, active: cap.active, historyCount: cap.history.length });
    });
  }
}

export interface CheckEntitlementInput {
  readonly tenantRef: string;
  readonly featureKey: string;
  /** Platform **emergency** override (Lumo-staff incident response), highest precedence. */
  readonly emergencyOverride?: OverrideEffect;
  /** Feature Library availability verdict (defaults to available). */
  readonly featureAvailable?: boolean;
  /** Developer feature-flag state; defaults to `true` (feature with no flag is not gated). */
  readonly flagEnabled?: boolean;
}

export interface EntitlementOutput {
  readonly featureKey: string;
  readonly allowed: boolean;
  readonly source: EntitlementSource;
}

/** Resolves a feature's availability in the fixed order Platform > Merchant > Plan > Flag (read-only). */
export class CheckEntitlement implements UseCase<CheckEntitlementInput, EntitlementOutput, DomainError> {
  constructor(private readonly deps: LicensingDeps) {}
  async execute(input: CheckEntitlementInput): Promise<Result<EntitlementOutput, DomainError>> {
    const now = this.deps.clock.now();
    const platform = await this.deps.overrides.findActive(input.tenantRef, input.featureKey, "platform");
    // Merchant-manual tier: prefer MerchantCapabilities (go-forward), fall back to the legacy MerchantFeatureOverride.
    const capability = await this.deps.capabilities.findByKey(`${input.tenantRef}:${input.featureKey}`);
    let merchantEffect = capability?.effectiveAt(now) ?? undefined;
    if (merchantEffect === undefined) {
      const legacy = await this.deps.overrides.findActive(input.tenantRef, input.featureKey, "merchant");
      if (legacy !== null && legacy.isActiveAt(now)) merchantEffect = legacy.effect;
    }
    let planEntitled = false;
    const sub = await this.deps.subscriptions.findByTenantRef(input.tenantRef);
    if (sub !== null && (sub.state === "trial" || sub.state === "active" || sub.state === "grace")) {
      const plan = await this.deps.plans.findByKey(sub.planKey);
      const pinned = plan?.versionAt(sub.planVersionNumber) ?? null;
      planEntitled = pinned?.entitles(input.featureKey) ?? false;
    }
    const verdict = resolver.resolve({
      ...(input.emergencyOverride !== undefined ? { emergencyOverride: input.emergencyOverride } : {}),
      ...(platform !== null && platform.isActiveAt(now) ? { platformOverride: platform.effect } : {}),
      ...(merchantEffect !== undefined ? { merchantOverride: merchantEffect } : {}),
      planEntitled,
      ...(input.featureAvailable !== undefined ? { featureAvailable: input.featureAvailable } : {}),
      flagEnabled: input.flagEnabled ?? true,
    });
    return ok({ featureKey: input.featureKey, allowed: verdict.allowed, source: verdict.source });
  }
}
