import { Entity, type UniqueEntityId } from "@platform/domain";
import { type PlanLimits, type PlanPricing } from "./value-objects/plan-spec";

/** A plan version's lifecycle. Once `published` (or `archived`) a version snapshot is **immutable**. */
export type PlanVersionStatus = "draft" | "scheduled" | "published" | "archived";

interface PlanVersionProps {
  readonly versionNumber: number;
  status: PlanVersionStatus;
  limits: PlanLimits;
  featureEntitlements: string[];
  pricing: PlanPricing;
  scheduledAt: Date | null;
}

/**
 * An immutable-once-published snapshot of a plan's limits + feature entitlements + pricing. Drafts are mutable
 * (edit/schedule); publishing freezes the snapshot. A `Subscription` pins a specific published `PlanVersion`, so
 * publishing a new version never affects existing subscribers (ADR-0018 addendum §A).
 */
export class PlanVersion extends Entity<PlanVersionProps> {
  static draft(id: UniqueEntityId, versionNumber: number, limits: PlanLimits, featureEntitlements: readonly string[], pricing: PlanPricing): PlanVersion {
    return new PlanVersion({ versionNumber, status: "draft", limits, featureEntitlements: [...featureEntitlements], pricing, scheduledAt: null }, id);
  }

  static reconstitute(id: UniqueEntityId, props: { readonly versionNumber: number; readonly status: PlanVersionStatus; readonly limits: PlanLimits; readonly featureEntitlements: readonly string[]; readonly pricing: PlanPricing; readonly scheduledAt: Date | null }): PlanVersion {
    return new PlanVersion({ versionNumber: props.versionNumber, status: props.status, limits: props.limits, featureEntitlements: [...props.featureEntitlements], pricing: props.pricing, scheduledAt: props.scheduledAt }, id);
  }

  private assertMutable(): void {
    if (this.props.status === "published" || this.props.status === "archived") throw new Error("A published/archived plan version is immutable");
  }

  edit(input: { limits?: PlanLimits; featureEntitlements?: readonly string[]; pricing?: PlanPricing }): void {
    this.assertMutable();
    if (input.limits !== undefined) this.props.limits = input.limits;
    if (input.featureEntitlements !== undefined) this.props.featureEntitlements = [...input.featureEntitlements];
    if (input.pricing !== undefined) this.props.pricing = input.pricing;
  }

  schedule(at: Date): void {
    this.assertMutable();
    this.props.status = "scheduled";
    this.props.scheduledAt = at;
  }

  publish(): void {
    this.props.status = "published";
    this.props.scheduledAt = null;
  }

  archive(): void {
    this.props.status = "archived";
  }

  entitles(featureKey: string): boolean {
    return this.props.featureEntitlements.includes(featureKey);
  }

  get versionNumber(): number { return this.props.versionNumber; }
  get status(): PlanVersionStatus { return this.props.status; }
  get limits(): PlanLimits { return this.props.limits; }
  get featureEntitlements(): readonly string[] { return this.props.featureEntitlements; }
  get pricing(): PlanPricing { return this.props.pricing; }
  get scheduledAt(): Date | null { return this.props.scheduledAt; }
}
