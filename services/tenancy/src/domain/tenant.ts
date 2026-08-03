import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import { TenancyChanged, type TenancyEventName } from "./events/tenancy-changed.event";
import { type TenantSlug } from "./value-objects/tenant-slug";

/** Tenant lifecycle. The Operations Center + Licensing subscription state react to suspend/activate/cancel. */
export type TenantStatus = "active" | "suspended" | "cancelled";
/** Physical isolation tier (ADR-0008 §4) — a composition/infra choice, invisible to domain logic. */
export type IsolationTier = "pooled" | "dedicated_schema" | "dedicated_db";

const TRANSITIONS: Readonly<Record<TenantStatus, readonly TenantStatus[]>> = {
  active: ["suspended", "cancelled"],
  suspended: ["active", "cancelled"],
  cancelled: [],
};

interface TenantProps {
  readonly slug: TenantSlug;
  name: string;
  status: TenantStatus;
  readonly isolationTier: IsolationTier;
  branding: Record<string, string>;
  subscriptionRef: string | null;
}

/**
 * A tenant — the merchant account/store identity. `tenant.id` **is** the platform `tenantId` primitive (ADR-0008);
 * contexts carry it, never model it. Owns slug/name/status/isolation-tier/white-label branding and a reference to
 * the licensing subscription (Licensing owns billing/entitlements). Upstream of everything.
 */
export class Tenant extends AggregateRoot<TenantProps> {
  static register(id: UniqueEntityId, slug: TenantSlug, name: string, isolationTier: IsolationTier, eventId: string, occurredAt: Date): Tenant {
    if (name.trim().length === 0) throw new BusinessRuleError("A tenant needs a name");
    const tenant = new Tenant({ slug, name: name.trim(), status: "active", isolationTier, branding: {}, subscriptionRef: null }, id);
    tenant.emit("tenancy.tenant.created", eventId, occurredAt);
    return tenant;
  }

  static reconstitute(
    id: UniqueEntityId,
    base: { readonly slug: TenantSlug; readonly name: string; readonly status: TenantStatus; readonly isolationTier: IsolationTier; readonly branding: Readonly<Record<string, string>>; readonly subscriptionRef: string | null; readonly version: number },
  ): Tenant {
    return new Tenant({ slug: base.slug, name: base.name, status: base.status, isolationTier: base.isolationTier, branding: { ...base.branding }, subscriptionRef: base.subscriptionRef }, id, base.version);
  }

  suspend(eventId: string, occurredAt: Date): void {
    this.transition("suspended", "tenancy.tenant.suspended", eventId, occurredAt);
  }

  activate(eventId: string, occurredAt: Date): void {
    if (this.props.status === "active") throw new BusinessRuleError("Tenant is already active");
    this.transition("active", "tenancy.tenant.activated", eventId, occurredAt);
  }

  cancel(eventId: string, occurredAt: Date): void {
    this.transition("cancelled", "tenancy.tenant.cancelled", eventId, occurredAt);
  }

  rebrand(branding: Readonly<Record<string, string>>, eventId: string, occurredAt: Date): void {
    if (this.props.status === "cancelled") throw new BusinessRuleError("A cancelled tenant cannot be rebranded");
    this.props.branding = { ...branding };
    this.emit("tenancy.tenant.rebranded", eventId, occurredAt);
  }

  linkSubscription(subscriptionRef: string, eventId: string, occurredAt: Date): void {
    if (subscriptionRef.trim().length === 0) throw new BusinessRuleError("A subscription ref is required");
    this.props.subscriptionRef = subscriptionRef.trim();
    this.emit("tenancy.tenant.subscription_linked", eventId, occurredAt);
  }

  get slug(): TenantSlug { return this.props.slug; }
  get name(): string { return this.props.name; }
  get status(): TenantStatus { return this.props.status; }
  get isolationTier(): IsolationTier { return this.props.isolationTier; }
  get branding(): Readonly<Record<string, string>> { return this.props.branding; }
  get subscriptionRef(): string | null { return this.props.subscriptionRef; }

  private transition(to: TenantStatus, event: TenancyEventName, eventId: string, occurredAt: Date): void {
    if (!TRANSITIONS[this.props.status].includes(to)) throw new BusinessRuleError(`Tenant cannot transition from "${this.props.status}" to "${to}"`);
    this.props.status = to;
    this.emit(event, eventId, occurredAt);
  }

  private emit(event: TenancyEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(new TenancyChanged({ eventId, aggregateId: this.id, occurredAt }, { aggregateId: this.id.toString(), aggregate: "tenant", key: this.props.slug.value, event, status: this.props.status }));
  }
}
