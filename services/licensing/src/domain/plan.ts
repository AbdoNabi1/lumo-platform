import { AggregateRoot, BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { LicensingChanged, type LicensingEventName } from "./events/licensing-changed.event";
import { PlanVersion } from "./plan-version";
import { PlanLimits, PlanPricing } from "./value-objects/plan-spec";

export type PlanTier = "free" | "starter" | "growth" | "professional" | "enterprise" | "custom";

interface PlanProps {
  readonly key: string;
  name: string;
  readonly tier: PlanTier;
  readonly versions: PlanVersion[];
  publishedVersionNumber: number | null;
}

export interface PlanVersionSpec {
  readonly limits: PlanLimits;
  readonly featureEntitlements: readonly string[];
  readonly pricing: PlanPricing;
}

/**
 * A plan — an editable, fully **versioned** product. Owns an append-only history of {@link PlanVersion}s (immutable
 * once published) plus at most one mutable draft, and a pointer to the currently-published version. Draft → edit →
 * schedule → publish; clone/rollback/archive/compare/preview. A `Subscription` pins a specific published version,
 * so **publishing a new version never affects existing subscribers** (ADR-0018 addendum §A).
 */
export class Plan extends AggregateRoot<PlanProps> {
  static create(id: UniqueEntityId, input: { readonly key: string; readonly name: string; readonly tier: PlanTier; readonly spec: PlanVersionSpec }, eventId: string, occurredAt: Date): Plan {
    if (input.key.trim().length === 0) throw new BusinessRuleError("A plan needs a key");
    if (input.name.trim().length === 0) throw new BusinessRuleError("A plan needs a name");
    const plan = new Plan({ key: input.key.trim(), name: input.name.trim(), tier: input.tier, versions: [], publishedVersionNumber: null }, id);
    plan.props.versions.push(PlanVersion.draft(plan.versionId(1), 1, input.spec.limits, input.spec.featureEntitlements, input.spec.pricing));
    plan.emit("licensing.plan.created", eventId, occurredAt);
    return plan;
  }

  static reconstitute(id: UniqueEntityId, base: { readonly key: string; readonly name: string; readonly tier: PlanTier; readonly publishedVersionNumber: number | null; readonly version: number }, extras: { readonly versions?: readonly PlanVersion[] } = {}): Plan {
    return new Plan({ key: base.key, name: base.name, tier: base.tier, versions: [...(extras.versions ?? [])], publishedVersionNumber: base.publishedVersionNumber }, id, base.version);
  }

  /** Edits the current draft's limits/entitlements/pricing. Fails if there is no draft. */
  editDraft(spec: Partial<PlanVersionSpec>, eventId: string, occurredAt: Date): void {
    const draft = this.draft();
    if (draft === null) throw new BusinessRuleError("No draft to edit — clone a version to start a new draft");
    draft.edit({ ...(spec.limits !== undefined ? { limits: spec.limits } : {}), ...(spec.featureEntitlements !== undefined ? { featureEntitlements: spec.featureEntitlements } : {}), ...(spec.pricing !== undefined ? { pricing: spec.pricing } : {}) });
    this.emit("licensing.plan.draft_updated", eventId, occurredAt);
  }

  /** Schedules the draft to publish at `at` (a scheduler publishes when due). */
  schedulePublish(at: Date, eventId: string, occurredAt: Date): void {
    const draft = this.requireDraft();
    draft.schedule(at);
    this.emit("licensing.plan.version_scheduled", eventId, occurredAt);
  }

  /** Publishes the draft (freezes it immutable) and points the plan at it. */
  publish(eventId: string, occurredAt: Date): void {
    const draft = this.requireDraft();
    draft.publish();
    this.props.publishedVersionNumber = draft.versionNumber;
    this.emit("licensing.plan.version_published", eventId, occurredAt);
  }

  /** Clones a version's snapshot into a new draft (only when no draft exists). Defaults to the published version. */
  clone(fromVersionNumber: number | null, eventId: string, occurredAt: Date): void {
    if (this.draft() !== null) throw new BusinessRuleError("A draft already exists — publish or archive it first");
    const source = fromVersionNumber !== null ? this.versionAt(fromVersionNumber) : this.publishedVersion();
    if (source === null) throw new BusinessRuleError("No source version to clone");
    const next = this.nextVersionNumber();
    this.props.versions.push(PlanVersion.draft(this.versionId(next), next, PlanLimits.from(source.limits.values), source.featureEntitlements, PlanPricing.from({ basePriceMinor: source.pricing.basePriceMinor, currency: source.pricing.currency, billingCycle: source.pricing.billingCycle, trialDays: source.pricing.trialDays, credits: source.pricing.credits })));
    this.emit("licensing.plan.version_cloned", eventId, occurredAt);
  }

  /** Re-points the published version to an earlier published version. Existing subscribers are unaffected. */
  rollback(toVersionNumber: number, eventId: string, occurredAt: Date): void {
    const target = this.versionAt(toVersionNumber);
    if (target === null || target.status !== "published") throw new BusinessRuleError(`Version ${toVersionNumber} is not a published version`);
    this.props.publishedVersionNumber = toVersionNumber;
    this.emit("licensing.plan.rolled_back", eventId, occurredAt);
  }

  /** Archives a version (never the currently-published one). */
  archive(versionNumber: number, eventId: string, occurredAt: Date): void {
    if (versionNumber === this.props.publishedVersionNumber) throw new BusinessRuleError("Cannot archive the currently-published version");
    const target = this.versionAt(versionNumber);
    if (target === null) throw new BusinessRuleError(`No version ${versionNumber}`);
    target.archive();
    this.emit("licensing.plan.version_archived", eventId, occurredAt);
  }

  versionAt(n: number): PlanVersion | null { return this.props.versions.find((v) => v.versionNumber === n) ?? null; }
  publishedVersion(): PlanVersion | null { return this.props.publishedVersionNumber === null ? null : this.versionAt(this.props.publishedVersionNumber); }
  draft(): PlanVersion | null { return this.props.versions.find((v) => v.status === "draft" || v.status === "scheduled") ?? null; }

  get key(): string { return this.props.key; }
  get name(): string { return this.props.name; }
  get tier(): PlanTier { return this.props.tier; }
  get versions(): readonly PlanVersion[] { return this.props.versions; }
  get publishedVersionNumber(): number | null { return this.props.publishedVersionNumber; }

  private requireDraft(): PlanVersion {
    const draft = this.draft();
    if (draft === null) throw new BusinessRuleError("No draft — clone a version to start a new draft");
    return draft;
  }

  private nextVersionNumber(): number {
    return this.props.versions.reduce((max, v) => Math.max(max, v.versionNumber), 0) + 1;
  }

  private versionId(n: number): UniqueEntityId {
    return UniqueEntityId.from(`${this.id.toString()}-v${n}`);
  }

  private emit(event: LicensingEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(new LicensingChanged({ eventId, aggregateId: this.id, occurredAt }, { aggregateId: this.id.toString(), aggregate: "plan", key: this.props.key, event, status: this.props.publishedVersionNumber === null ? "draft" : "published" }));
  }
}
