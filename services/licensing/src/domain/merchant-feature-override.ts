import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import { LicensingChanged, type LicensingEventName } from "./events/licensing-changed.event";

/** Who set the override. `platform` (Lumo staff) outranks `merchant` in the evaluation order. */
export type OverrideLevel = "platform" | "merchant";
export type OverrideEffect = "enabled" | "disabled";

interface MerchantFeatureOverrideProps {
  readonly key: string;
  readonly tenantRef: string;
  readonly featureKey: string;
  readonly level: OverrideLevel;
  effect: OverrideEffect;
  /** Null ⇒ permanent; otherwise the override is inactive once `now > expiresAt`. */
  expiresAt: Date | null;
  note: string;
  active: boolean;
}

/**
 * A manual merchant-feature override (ADR-0018 addendum §D) — the layer above plan entitlements that lets
 * Support/Operations (merchant level) or Lumo staff (platform level) enable/disable a capability without changing
 * the plan. Supports temporary grants/blocks (expiry) + notes; every mutation is WORM-audited by the caller.
 */
export class MerchantFeatureOverride extends AggregateRoot<MerchantFeatureOverrideProps> {
  static set(id: UniqueEntityId, input: { readonly tenantRef: string; readonly featureKey: string; readonly level: OverrideLevel; readonly effect: OverrideEffect; readonly expiresAt?: Date | null; readonly note?: string }, eventId: string, occurredAt: Date): MerchantFeatureOverride {
    if (input.tenantRef.trim().length === 0 || input.featureKey.trim().length === 0) throw new BusinessRuleError("An override needs a tenant and a feature");
    const key = `${input.tenantRef.trim()}:${input.featureKey.trim()}:${input.level}`;
    const override = new MerchantFeatureOverride({ key, tenantRef: input.tenantRef.trim(), featureKey: input.featureKey.trim(), level: input.level, effect: input.effect, expiresAt: input.expiresAt ?? null, note: input.note ?? "", active: true }, id);
    override.emit("licensing.feature_override.set", eventId, occurredAt);
    return override;
  }

  static reconstitute(id: UniqueEntityId, base: { readonly key: string; readonly tenantRef: string; readonly featureKey: string; readonly level: OverrideLevel; readonly effect: OverrideEffect; readonly expiresAt: Date | null; readonly note: string; readonly active: boolean; readonly version: number }): MerchantFeatureOverride {
    return new MerchantFeatureOverride({ key: base.key, tenantRef: base.tenantRef, featureKey: base.featureKey, level: base.level, effect: base.effect, expiresAt: base.expiresAt, note: base.note, active: base.active }, id, base.version);
  }

  update(effect: OverrideEffect, expiresAt: Date | null, note: string, eventId: string, occurredAt: Date): void {
    this.props.effect = effect;
    this.props.expiresAt = expiresAt;
    this.props.note = note;
    this.props.active = true;
    this.emit("licensing.feature_override.set", eventId, occurredAt);
  }

  clear(eventId: string, occurredAt: Date): void {
    if (!this.props.active) throw new BusinessRuleError("Override is already cleared");
    this.props.active = false;
    this.emit("licensing.feature_override.cleared", eventId, occurredAt);
  }

  /** True when the override is active and not expired at `now`. */
  isActiveAt(now: Date): boolean {
    return this.props.active && (this.props.expiresAt === null || this.props.expiresAt.getTime() > now.getTime());
  }

  get key(): string { return this.props.key; }
  get tenantRef(): string { return this.props.tenantRef; }
  get featureKey(): string { return this.props.featureKey; }
  get level(): OverrideLevel { return this.props.level; }
  get effect(): OverrideEffect { return this.props.effect; }
  get expiresAt(): Date | null { return this.props.expiresAt; }
  get note(): string { return this.props.note; }
  get active(): boolean { return this.props.active; }

  private emit(event: LicensingEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(new LicensingChanged({ eventId, aggregateId: this.id, occurredAt }, { aggregateId: this.id.toString(), aggregate: "feature_override", key: this.props.key, event, status: this.props.active ? "active" : "cleared" }));
  }
}
