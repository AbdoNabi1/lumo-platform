import { Entity, type UniqueEntityId } from "@platform/domain";

export type OrderEventType = "placed" | "paid" | "refunded";

interface OrderEventProps {
  readonly type: OrderEventType;
  readonly occurredAt: Date;
}

/**
 * An append-only entry in an order's history. The order's status is **derived** from the latest
 * entry — status is never mutated in place.
 */
export class OrderEvent extends Entity<OrderEventProps> {
  static create(id: UniqueEntityId, type: OrderEventType, occurredAt: Date): OrderEvent {
    return new OrderEvent({ type, occurredAt }, id);
  }

  get type(): OrderEventType {
    return this.props.type;
  }

  get occurredAt(): Date {
    return this.props.occurredAt;
  }
}
