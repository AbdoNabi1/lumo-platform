import { DomainEvent, type DomainEventProps } from "@platform/domain";

/** The canonical integration-event names Tenancy publishes — each a 3-segment `<context>.<aggregate>.<event>`. */
export type TenancyEventName =
  | "tenancy.tenant.created"
  | "tenancy.tenant.activated"
  | "tenancy.tenant.suspended"
  | "tenancy.tenant.cancelled"
  | "tenancy.tenant.rebranded"
  | "tenancy.tenant.subscription_linked"
  | "tenancy.workspace.created"
  | "tenancy.workspace.configured"
  | "tenancy.workspace.archived";

export interface TenancyChangedData {
  readonly aggregateId: string;
  /** The aggregate segment used as the integration event's `aggregateType`. */
  readonly aggregate: "tenant" | "workspace";
  readonly key: string;
  readonly event: TenancyEventName;
  readonly status: string;
}

/**
 * Raised on every validated Tenancy fact (tenant + workspace lifecycle). The translator maps it to the canonical
 * `event` type it carries. Tenancy is upstream of everything and owns tenant identity (ADR-0008 addendum); the
 * `tenantId` platform primitive is unchanged. PII-free, tenant-aware, outbox.
 */
export class TenancyChanged extends DomainEvent {
  readonly eventName = "tenancy.changed";
  readonly data: TenancyChangedData;

  constructor(props: DomainEventProps, data: TenancyChangedData) {
    super(props);
    this.data = data;
  }
}
