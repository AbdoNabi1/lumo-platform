import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { TenancyChanged } from "../domain/events/tenancy-changed.event";

/** Maps Tenancy domain events to integration events (carries canonical `event` name + `aggregate` segment). */
export class TenancyEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof TenancyChanged) {
      return { type: event.data.event, eventVersion: 1, aggregateType: event.data.aggregate, payload: event.data };
    }
    return undefined;
  }
}

/**
 * The canonical integration events Tenancy publishes (runtime-verified by `tenancyModule`). Every type is
 * `<context>.<aggregate>.<event>`. Tenancy owns tenant identity (ADR-0008 addendum); PII-free, tenant-aware.
 */
export const TENANCY_PUBLISHED_EVENTS = [
  "tenancy.tenant.created",
  "tenancy.tenant.activated",
  "tenancy.tenant.suspended",
  "tenancy.tenant.cancelled",
  "tenancy.tenant.rebranded",
  "tenancy.tenant.subscription_linked",
  "tenancy.workspace.created",
  "tenancy.workspace.configured",
  "tenancy.workspace.archived",
] as const;
