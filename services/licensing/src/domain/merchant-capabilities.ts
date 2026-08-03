import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import { LicensingChanged, type LicensingEventName } from "./events/licensing-changed.event";
import type { OverrideEffect } from "./merchant-feature-override";

/** The provenance of a capability grant (ADR-0018 addendum-2 §F). Drives reporting + expiry semantics. */
export type CapabilitySource = "manual" | "temporary" | "trial" | "beta" | "enterprise" | "sales" | "support";

export const CAPABILITY_SOURCES: readonly CapabilitySource[] = ["manual", "temporary", "trial", "beta", "enterprise", "sales", "support"];

export function isCapabilitySource(value: string): value is CapabilitySource {
  return (CAPABILITY_SOURCES as readonly string[]).includes(value);
}

/** An append-only audit entry recording one capability grant/revoke. */
export interface CapabilityGrant {
  readonly effect: OverrideEffect;
  readonly source: CapabilitySource;
  readonly expiresAt: string | null;
  readonly reason: string;
  readonly notes: string;
  readonly active: boolean;
  readonly at: string;
}

interface MerchantCapabilitiesProps {
  readonly key: string;
  readonly tenantRef: string;
  readonly featureKey: string;
  effect: OverrideEffect;
  source: CapabilitySource;
  expiresAt: Date | null;
  reason: string;
  notes: string;
  active: boolean;
  readonly history: CapabilityGrant[];
}

/**
 * The dedicated **operational override layer** (ADR-0018 addendum-2 §F) — distinct from `Subscription` (commercial
 * entitlements only). A per-tenant × feature capability grant with a provenance `source` (manual/temporary/trial/
 * beta/enterprise/sales/support), expiration, reason, notes, and an **append-only audit history**. The
 * `EntitlementResolver`'s Merchant-Manual-Override tier reads it.
 */
export class MerchantCapabilities extends AggregateRoot<MerchantCapabilitiesProps> {
  static grant(id: UniqueEntityId, input: { readonly tenantRef: string; readonly featureKey: string; readonly effect: OverrideEffect; readonly source: CapabilitySource; readonly expiresAt?: Date | null; readonly reason?: string; readonly notes?: string }, eventId: string, occurredAt: Date): MerchantCapabilities {
    if (input.tenantRef.trim().length === 0 || input.featureKey.trim().length === 0) throw new BusinessRuleError("A capability needs a tenant and a feature");
    const key = `${input.tenantRef.trim()}:${input.featureKey.trim()}`;
    const cap = new MerchantCapabilities({ key, tenantRef: input.tenantRef.trim(), featureKey: input.featureKey.trim(), effect: input.effect, source: input.source, expiresAt: input.expiresAt ?? null, reason: input.reason ?? "", notes: input.notes ?? "", active: true, history: [] }, id);
    cap.record(occurredAt);
    cap.emit("licensing.merchant_capability.granted", eventId, occurredAt);
    return cap;
  }

  static reconstitute(id: UniqueEntityId, base: { readonly key: string; readonly tenantRef: string; readonly featureKey: string; readonly effect: OverrideEffect; readonly source: CapabilitySource; readonly expiresAt: Date | null; readonly reason: string; readonly notes: string; readonly active: boolean; readonly version: number }, extras: { readonly history?: readonly CapabilityGrant[] } = {}): MerchantCapabilities {
    return new MerchantCapabilities({ key: base.key, tenantRef: base.tenantRef, featureKey: base.featureKey, effect: base.effect, source: base.source, expiresAt: base.expiresAt, reason: base.reason, notes: base.notes, active: base.active, history: [...(extras.history ?? [])] }, id, base.version);
  }

  /** Re-grants (updates the current grant + appends to the audit history). */
  regrant(input: { effect: OverrideEffect; source: CapabilitySource; expiresAt?: Date | null; reason?: string; notes?: string }, eventId: string, occurredAt: Date): void {
    this.props.effect = input.effect;
    this.props.source = input.source;
    this.props.expiresAt = input.expiresAt ?? null;
    this.props.reason = input.reason ?? "";
    this.props.notes = input.notes ?? "";
    this.props.active = true;
    this.record(occurredAt);
    this.emit("licensing.merchant_capability.granted", eventId, occurredAt);
  }

  revoke(reason: string, eventId: string, occurredAt: Date): void {
    if (!this.props.active) throw new BusinessRuleError("Capability is already revoked");
    this.props.active = false;
    this.props.reason = reason;
    this.record(occurredAt);
    this.emit("licensing.merchant_capability.revoked", eventId, occurredAt);
  }

  /** The effective override effect at `now` (null when inactive/expired ⇒ the resolver skips this tier). */
  effectiveAt(now: Date): OverrideEffect | null {
    if (!this.props.active) return null;
    if (this.props.expiresAt !== null && this.props.expiresAt.getTime() <= now.getTime()) return null;
    return this.props.effect;
  }

  get key(): string { return this.props.key; }
  get tenantRef(): string { return this.props.tenantRef; }
  get featureKey(): string { return this.props.featureKey; }
  get effect(): OverrideEffect { return this.props.effect; }
  get source(): CapabilitySource { return this.props.source; }
  get expiresAt(): Date | null { return this.props.expiresAt; }
  get reason(): string { return this.props.reason; }
  get notes(): string { return this.props.notes; }
  get active(): boolean { return this.props.active; }
  get history(): readonly CapabilityGrant[] { return this.props.history; }

  private record(at: Date): void {
    this.props.history.push({ effect: this.props.effect, source: this.props.source, expiresAt: this.props.expiresAt === null ? null : this.props.expiresAt.toISOString(), reason: this.props.reason, notes: this.props.notes, active: this.props.active, at: at.toISOString() });
  }

  private emit(event: LicensingEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(new LicensingChanged({ eventId, aggregateId: this.id, occurredAt }, { aggregateId: this.id.toString(), aggregate: "merchant_capability", key: this.props.key, event, status: this.props.active ? "active" : "revoked" }));
  }
}
