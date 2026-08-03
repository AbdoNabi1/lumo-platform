import type { DomainEvent } from "@platform/domain";
import type { IntegrationEventDescriptor, IntegrationEventTranslator } from "@platform/messaging";
import { ConsentChanged } from "../domain/events/consent-changed.event";
import { CustomerRegistered } from "../domain/events/customer-registered.event";
import { MembershipCreated } from "../domain/events/membership-created.event";
import { MembershipRoleChanged } from "../domain/events/membership-role-changed.event";
import { OrganizationCreated } from "../domain/events/organization-created.event";
import { UserCreated } from "../domain/events/user-created.event";
import { UserDeactivated } from "../domain/events/user-deactivated.event";
import { UserUpdated } from "../domain/events/user-updated.event";

/**
 * Maps Identity domain events to integration events. Deliberately does NOT forward PII
 * (`email`/`name`) onto integration events (data minimization, ADR-0006): they are long-retained and
 * shared across contexts, so raw PII would make GDPR erasure a topic rewrite. Consumers that need
 * profile details fetch them from Identity by id. Access events carry only ids + non-PII references
 * (`tenantId`, `role`, `slug`).
 */
export class IdentityEventTranslator implements IntegrationEventTranslator {
  translate(event: DomainEvent): IntegrationEventDescriptor | undefined {
    if (event instanceof CustomerRegistered) {
      return {
        type: "identity.customer.registered",
        eventVersion: 1,
        aggregateType: "customer",
        payload: { customerId: event.aggregateId.toString() },
      };
    }
    if (event instanceof ConsentChanged) {
      return {
        type: "identity.customer.consent_changed",
        eventVersion: 1,
        aggregateType: "customer",
        payload: event.data,
      };
    }
    if (event instanceof UserCreated) {
      return {
        type: "identity.user.created",
        eventVersion: 1,
        aggregateType: "user",
        payload: { userId: event.aggregateId.toString(), tenantId: event.data.tenantId },
      };
    }
    if (event instanceof UserUpdated) {
      return {
        type: "identity.user.updated",
        eventVersion: 1,
        aggregateType: "user",
        payload: { userId: event.aggregateId.toString() },
      };
    }
    if (event instanceof UserDeactivated) {
      return {
        type: "identity.user.deactivated",
        eventVersion: 1,
        aggregateType: "user",
        payload: { userId: event.aggregateId.toString() },
      };
    }
    if (event instanceof OrganizationCreated) {
      return {
        type: "identity.organization.created",
        eventVersion: 1,
        aggregateType: "organization",
        payload: {
          organizationId: event.aggregateId.toString(),
          slug: event.data.slug,
          tenantId: event.data.tenantId,
        },
      };
    }
    if (event instanceof MembershipCreated) {
      return {
        type: "identity.membership.created",
        eventVersion: 1,
        aggregateType: "membership",
        payload: {
          membershipId: event.aggregateId.toString(),
          userId: event.data.userId,
          organizationId: event.data.organizationId,
          role: event.data.role,
        },
      };
    }
    if (event instanceof MembershipRoleChanged) {
      return {
        type: "identity.membership.role_changed",
        eventVersion: 1,
        aggregateType: "membership",
        payload: { membershipId: event.aggregateId.toString(), role: event.data.role },
      };
    }
    return undefined;
  }
}

/**
 * The canonical integration-event contract Identity's access domain publishes. Every type is
 * `<context>.<aggregate>.<event>` (platform contract; runtime-verified by `identityModule`). No
 * `identity.permission.*` here — permissions are owned by Keto (ADR-0007/0023), not Identity.
 */
export const IDENTITY_PUBLISHED_EVENTS = [
  "identity.user.created",
  "identity.user.updated",
  "identity.user.deactivated",
  "identity.organization.created",
  "identity.membership.created",
  "identity.membership.role_changed",
  // Customer consent — owned/emitted by Identity, consumed by Security's consent projection (H-2).
  "identity.customer.consent_changed",
] as const;
