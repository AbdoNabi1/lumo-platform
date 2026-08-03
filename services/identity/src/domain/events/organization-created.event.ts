import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface OrganizationCreatedData {
  readonly name: string;
  readonly slug: string;
  readonly tenantId: string;
}

/** Raised when an organization is created. Canonical integration type: `identity.organization.created`. */
export class OrganizationCreated extends DomainEvent {
  readonly eventName = "identity.organization.created";
  readonly data: OrganizationCreatedData;

  constructor(props: DomainEventProps, data: OrganizationCreatedData) {
    super(props);
    this.data = data;
  }
}
