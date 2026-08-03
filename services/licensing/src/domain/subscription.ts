import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import { LicensingChanged, type LicensingEventName } from "./events/licensing-changed.event";

export type SubscriptionState = "trial" | "active" | "grace" | "expired" | "suspended" | "cancelled";

const TRANSITIONS: Readonly<Record<SubscriptionState, readonly SubscriptionState[]>> = {
  trial: ["active", "expired", "suspended", "cancelled"],
  active: ["grace", "suspended", "expired", "cancelled"],
  grace: ["active", "expired", "suspended", "cancelled"],
  suspended: ["active", "cancelled"],
  expired: ["active", "cancelled"],
  cancelled: [],
};

/** Additive billing policy (ADR-0018 addendum-2 §H). All optional — a Sprint-5.5 subscription has none set. */
export interface SubscriptionPolicy {
  readonly renewalSchedule: string | null;
  readonly gracePeriodDays: number | null;
  readonly retryPolicy: string | null;
}

interface SubscriptionProps {
  readonly tenantRef: string;
  planKey: string;
  /** The **immutable** plan version this subscription is pinned to (ADR-0018 addendum §A). */
  planVersionNumber: number;
  state: SubscriptionState;
  trialEndsAt: Date | null;
  currentPeriodEnd: Date | null;
  paused: boolean;
  resumeAt: Date | null;
  renewalSchedule: string | null;
  gracePeriodDays: number | null;
  retryPolicy: string | null;
  cancellationReason: string | null;
}

/**
 * A tenant's subscription — pinned to a **specific immutable `PlanVersion`**. Publishing a new plan version never
 * changes this pin; only an explicit upgrade/downgrade re-points it. Lifecycle: trial/active/grace/expired/
 * suspended/cancelled.
 */
export class Subscription extends AggregateRoot<SubscriptionProps> {
  static start(id: UniqueEntityId, input: { readonly tenantRef: string; readonly planKey: string; readonly planVersionNumber: number; readonly trial?: boolean; readonly trialEndsAt?: Date | null; readonly currentPeriodEnd?: Date | null }, eventId: string, occurredAt: Date): Subscription {
    if (input.tenantRef.trim().length === 0) throw new BusinessRuleError("A subscription needs a tenant");
    if (input.planKey.trim().length === 0) throw new BusinessRuleError("A subscription needs a plan");
    const sub = new Subscription(
      { tenantRef: input.tenantRef.trim(), planKey: input.planKey.trim(), planVersionNumber: input.planVersionNumber, state: input.trial === true ? "trial" : "active", trialEndsAt: input.trialEndsAt ?? null, currentPeriodEnd: input.currentPeriodEnd ?? null, paused: false, resumeAt: null, renewalSchedule: null, gracePeriodDays: null, retryPolicy: null, cancellationReason: null },
      id,
    );
    sub.emit("licensing.subscription.started", eventId, occurredAt);
    return sub;
  }

  static reconstitute(id: UniqueEntityId, base: { readonly tenantRef: string; readonly planKey: string; readonly planVersionNumber: number; readonly state: SubscriptionState; readonly trialEndsAt: Date | null; readonly currentPeriodEnd: Date | null; readonly version: number; readonly paused?: boolean; readonly resumeAt?: Date | null; readonly renewalSchedule?: string | null; readonly gracePeriodDays?: number | null; readonly retryPolicy?: string | null; readonly cancellationReason?: string | null }): Subscription {
    return new Subscription({ tenantRef: base.tenantRef, planKey: base.planKey, planVersionNumber: base.planVersionNumber, state: base.state, trialEndsAt: base.trialEndsAt, currentPeriodEnd: base.currentPeriodEnd, paused: base.paused ?? false, resumeAt: base.resumeAt ?? null, renewalSchedule: base.renewalSchedule ?? null, gracePeriodDays: base.gracePeriodDays ?? null, retryPolicy: base.retryPolicy ?? null, cancellationReason: base.cancellationReason ?? null }, id, base.version);
  }

  activate(eventId: string, occurredAt: Date): void { this.apply("active", "licensing.subscription.activated", eventId, occurredAt); }
  enterGrace(eventId: string, occurredAt: Date): void { this.apply("grace", "licensing.subscription.grace", eventId, occurredAt); }
  expire(eventId: string, occurredAt: Date): void { this.apply("expired", "licensing.subscription.expired", eventId, occurredAt); }
  suspend(eventId: string, occurredAt: Date): void { this.apply("suspended", "licensing.subscription.suspended", eventId, occurredAt); }
  /** Resumes a paused subscription (clears the pause) or, if not paused, transitions grace/suspended → active. */
  resume(eventId: string, occurredAt: Date): void {
    if (this.props.paused) {
      this.props.paused = false;
      this.props.resumeAt = null;
      this.emit("licensing.subscription.resumed", eventId, occurredAt);
      return;
    }
    this.apply("active", "licensing.subscription.resumed", eventId, occurredAt);
  }

  cancel(eventId: string, occurredAt: Date, reason?: string): void {
    if (reason !== undefined) this.props.cancellationReason = reason;
    this.apply("cancelled", "licensing.subscription.cancelled", eventId, occurredAt);
  }

  /** Pauses billing without changing the commercial state; a scheduler resumes at `resumeAt` (if set). */
  pause(resumeAt: Date | null, eventId: string, occurredAt: Date): void {
    if (this.props.state === "cancelled") throw new BusinessRuleError("A cancelled subscription cannot be paused");
    this.props.paused = true;
    this.props.resumeAt = resumeAt;
    this.emit("licensing.subscription.paused", eventId, occurredAt);
  }

  /** Sets the renewal schedule / grace period / retry policy (billing extension). */
  setPolicy(policy: { renewalSchedule?: string | null; gracePeriodDays?: number | null; retryPolicy?: string | null }, eventId: string, occurredAt: Date): void {
    if (policy.renewalSchedule !== undefined) this.props.renewalSchedule = policy.renewalSchedule;
    if (policy.gracePeriodDays !== undefined) this.props.gracePeriodDays = policy.gracePeriodDays;
    if (policy.retryPolicy !== undefined) this.props.retryPolicy = policy.retryPolicy;
    this.emit("licensing.subscription.policy_updated", eventId, occurredAt);
  }

  renew(currentPeriodEnd: Date, eventId: string, occurredAt: Date): void {
    if (this.props.state === "cancelled") throw new BusinessRuleError("A cancelled subscription cannot be renewed");
    this.props.currentPeriodEnd = currentPeriodEnd;
    if (this.props.state === "expired" || this.props.state === "grace") this.props.state = "active";
    this.emit("licensing.subscription.renewed", eventId, occurredAt);
  }

  /** Re-pins the subscription to a new plan version (upgrade = higher tier, downgrade = lower). */
  changePlan(kind: "upgrade" | "downgrade", planKey: string, planVersionNumber: number, eventId: string, occurredAt: Date): void {
    if (this.props.state === "cancelled") throw new BusinessRuleError("A cancelled subscription cannot change plan");
    this.props.planKey = planKey.trim();
    this.props.planVersionNumber = planVersionNumber;
    this.props.state = "active";
    this.emit(kind === "upgrade" ? "licensing.subscription.upgraded" : "licensing.subscription.downgraded", eventId, occurredAt);
  }

  get tenantRef(): string { return this.props.tenantRef; }
  get planKey(): string { return this.props.planKey; }
  get planVersionNumber(): number { return this.props.planVersionNumber; }
  get state(): SubscriptionState { return this.props.state; }
  get trialEndsAt(): Date | null { return this.props.trialEndsAt; }
  get currentPeriodEnd(): Date | null { return this.props.currentPeriodEnd; }
  get paused(): boolean { return this.props.paused; }
  get resumeAt(): Date | null { return this.props.resumeAt; }
  get renewalSchedule(): string | null { return this.props.renewalSchedule; }
  get gracePeriodDays(): number | null { return this.props.gracePeriodDays; }
  get retryPolicy(): string | null { return this.props.retryPolicy; }
  get cancellationReason(): string | null { return this.props.cancellationReason; }

  /** Read-only projection of the next renewal (the next charge date + whether billing is currently paused). */
  renewalPreview(): { readonly nextChargeAt: string | null; readonly schedule: string | null; readonly paused: boolean } {
    return { nextChargeAt: this.props.currentPeriodEnd === null ? null : this.props.currentPeriodEnd.toISOString(), schedule: this.props.renewalSchedule, paused: this.props.paused };
  }

  private apply(to: SubscriptionState, event: LicensingEventName, eventId: string, occurredAt: Date): void {
    if (!TRANSITIONS[this.props.state].includes(to)) throw new BusinessRuleError(`Subscription cannot transition from "${this.props.state}" to "${to}"`);
    this.props.state = to;
    this.emit(event, eventId, occurredAt);
  }

  private emit(event: LicensingEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(new LicensingChanged({ eventId, aggregateId: this.id, occurredAt }, { aggregateId: this.id.toString(), aggregate: "subscription", key: this.props.tenantRef, event, status: this.props.state }));
  }
}
