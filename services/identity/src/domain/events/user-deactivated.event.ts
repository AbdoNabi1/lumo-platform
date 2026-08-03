import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface UserDeactivatedData {
  readonly reason: string;
}

/**
 * Raised when a user is deactivated. Identity never hard-deletes an identity (audit + referential
 * integrity); deactivation is the audit-safe realization of "delete". Canonical integration type:
 * `identity.user.deactivated`.
 */
export class UserDeactivated extends DomainEvent {
  readonly eventName = "identity.user.deactivated";
  readonly data: UserDeactivatedData;

  constructor(props: DomainEventProps, data: UserDeactivatedData) {
    super(props);
    this.data = data;
  }
}
