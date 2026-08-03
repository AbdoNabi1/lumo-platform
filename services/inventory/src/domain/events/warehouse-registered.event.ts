import { DomainEvent, type DomainEventProps } from "@platform/domain";

export interface WarehouseRegisteredData {
  readonly code: string;
  readonly name: string;
}

/** Raised when a warehouse (stock location) is registered. */
export class WarehouseRegistered extends DomainEvent {
  readonly eventName = "inventory.warehouse.registered";
  readonly data: WarehouseRegisteredData;

  constructor(props: DomainEventProps, data: WarehouseRegisteredData) {
    super(props);
    this.data = data;
  }
}
