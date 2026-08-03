import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { LicensingChanged } from "../domain/events/licensing-changed.event";

/** Maps Licensing domain events to integration events (carries canonical `event` name + `aggregate` segment). */
export class LicensingEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof LicensingChanged) {
      return { type: event.data.event, eventVersion: 1, aggregateType: event.data.aggregate, payload: event.data };
    }
    return undefined;
  }
}

/**
 * The canonical integration events Licensing publishes (runtime-verified by `licensingModule`). Every type is
 * `<context>.<aggregate>.<event>`. Licensing owns plans/entitlements/metering/billing; it owns no source data
 * (usage is consumed from `platform.usage.recorded`).
 */
export const LICENSING_PUBLISHED_EVENTS = [
  "licensing.plan.created",
  "licensing.plan.draft_updated",
  "licensing.plan.version_scheduled",
  "licensing.plan.version_published",
  "licensing.plan.version_cloned",
  "licensing.plan.version_archived",
  "licensing.plan.rolled_back",
  "licensing.subscription.started",
  "licensing.subscription.activated",
  "licensing.subscription.upgraded",
  "licensing.subscription.downgraded",
  "licensing.subscription.grace",
  "licensing.subscription.expired",
  "licensing.subscription.suspended",
  "licensing.subscription.resumed",
  "licensing.subscription.cancelled",
  "licensing.subscription.renewed",
  "licensing.feature_override.set",
  "licensing.feature_override.cleared",
  "licensing.merchant_capability.granted",
  "licensing.merchant_capability.revoked",
  "licensing.subscription.paused",
  "licensing.subscription.policy_updated",
  "licensing.usage_counter.recorded",
  "licensing.usage_counter.reset",
  "licensing.invoice.issued",
  "licensing.invoice.paid",
  "licensing.invoice.voided",
  "licensing.credit.granted",
  "licensing.credit.consumed",
  "licensing.credit.expired",
] as const;
