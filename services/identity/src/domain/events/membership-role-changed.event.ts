import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface MembershipRoleChangedData {
  readonly role: string;
}

/**
 * Raised when a membership's role is reassigned (the mission's "role assigned" fact, scoped to a
 * membership). The `role` is a name reference; permission mapping is owned by Keto (ADR-0007/0023).
 * Canonical integration type: `identity.membership.role_changed`.
 */
export class MembershipRoleChanged extends DomainEvent {
  readonly eventName = "identity.membership.role_changed";
  readonly data: MembershipRoleChangedData;

  constructor(props: DomainEventProps, data: MembershipRoleChangedData) {
    super(props);
    this.data = data;
  }
}
