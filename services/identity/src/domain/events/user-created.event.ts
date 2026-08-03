import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface UserCreatedData {
  readonly email: string;
  readonly name: string;
  readonly tenantId: string;
}

/** Raised when a platform user account is created. Canonical integration type: `identity.user.created`. */
export class UserCreated extends DomainEvent {
  readonly eventName = "identity.user.created";
  readonly data: UserCreatedData;

  constructor(props: DomainEventProps, data: UserCreatedData) {
    super(props);
    this.data = data;
  }
}
