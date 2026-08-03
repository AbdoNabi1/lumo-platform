import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface MembershipCreatedData {
  readonly userId: string;
  readonly organizationId: string;
  readonly role: string;
}

/**
 * Raised when a user joins an organization with a role. The `role` is a **name reference** — the
 * permissions it maps to are owned by the authorization platform (Keto / ADR-0007/0023), not Identity.
 * Canonical integration type: `identity.membership.created`.
 */
export class MembershipCreated extends DomainEvent {
  readonly eventName = "identity.membership.created";
  readonly data: MembershipCreatedData;

  constructor(props: DomainEventProps, data: MembershipCreatedData) {
    super(props);
    this.data = data;
  }
}
