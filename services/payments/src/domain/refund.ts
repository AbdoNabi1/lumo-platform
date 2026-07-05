import { Entity, type Money, type UniqueEntityId } from "@platform/domain";

interface RefundProps {
  readonly amount: Money;
  readonly occurredAt: Date;
}

/** A refund issued against a captured payment intent (identity by id). */
export class Refund extends Entity<RefundProps> {
  static create(id: UniqueEntityId, amount: Money, occurredAt: Date): Refund {
    return new Refund({ amount, occurredAt }, id);
  }

  get amount(): Money {
    return this.props.amount;
  }

  get occurredAt(): Date {
    return this.props.occurredAt;
  }
}
