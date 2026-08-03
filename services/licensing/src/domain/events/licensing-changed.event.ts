import { DomainEvent, type DomainEventProps } from "@platform/domain";

/** The canonical integration-event names Licensing publishes — each a 3-segment `<context>.<aggregate>.<event>`. */
export type LicensingEventName =
  | "licensing.plan.created"
  | "licensing.plan.draft_updated"
  | "licensing.plan.version_scheduled"
  | "licensing.plan.version_published"
  | "licensing.plan.version_cloned"
  | "licensing.plan.version_archived"
  | "licensing.plan.rolled_back"
  | "licensing.subscription.started"
  | "licensing.subscription.activated"
  | "licensing.subscription.upgraded"
  | "licensing.subscription.downgraded"
  | "licensing.subscription.grace"
  | "licensing.subscription.expired"
  | "licensing.subscription.suspended"
  | "licensing.subscription.resumed"
  | "licensing.subscription.cancelled"
  | "licensing.subscription.renewed"
  | "licensing.feature_override.set"
  | "licensing.feature_override.cleared"
  | "licensing.merchant_capability.granted"
  | "licensing.merchant_capability.revoked"
  | "licensing.subscription.paused"
  | "licensing.subscription.policy_updated"
  | "licensing.usage_counter.recorded"
  | "licensing.usage_counter.reset"
  | "licensing.invoice.issued"
  | "licensing.invoice.paid"
  | "licensing.invoice.voided"
  | "licensing.credit.granted"
  | "licensing.credit.consumed"
  | "licensing.credit.expired";

export type LicensingAggregate = "plan" | "subscription" | "feature_override" | "merchant_capability" | "usage_counter" | "invoice" | "credit";

export interface LicensingChangedData {
  readonly aggregateId: string;
  /** The aggregate segment used as the integration event's `aggregateType`. */
  readonly aggregate: LicensingAggregate;
  readonly key: string;
  readonly event: LicensingEventName;
  readonly status: string;
}

/**
 * Raised on every validated Licensing fact (plan versioning, subscription lifecycle, feature overrides, usage
 * counters, billing). The translator maps it to the canonical `event` type it carries. Licensing owns plans/
 * entitlements/metering/billing; it **owns no source data** (usage is consumed from `platform.usage.recorded`).
 * PII-free, tenant-aware, outbox.
 */
export class LicensingChanged extends DomainEvent {
  readonly eventName = "licensing.changed";
  readonly data: LicensingChangedData;

  constructor(props: DomainEventProps, data: LicensingChangedData) {
    super(props);
    this.data = data;
  }
}
