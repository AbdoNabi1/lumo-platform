import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface UserUpdatedData {
  readonly name: string;
}

/** Raised when a user's mutable profile changes. Canonical integration type: `identity.user.updated`. */
export class UserUpdated extends DomainEvent {
  readonly eventName = "identity.user.updated";
  readonly data: UserUpdatedData;

  constructor(props: DomainEventProps, data: UserUpdatedData) {
    super(props);
    this.data = data;
  }
}
