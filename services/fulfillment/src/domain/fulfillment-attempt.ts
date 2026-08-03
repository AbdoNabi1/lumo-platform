import { Entity, type UniqueEntityId } from "@platform/domain";

/** The kind of a fulfillment attempt recorded in the append-only attempt log. */
export type FulfillmentAttemptKind = "transition" | "reservation" | "shipment" | "carrier_webhook";

interface FulfillmentAttemptProps {
  readonly kind: FulfillmentAttemptKind;
  /** The resulting status (or carrier-webhook kind) — the attempt outcome. */
  readonly status: string;
  readonly occurredAt: Date;
}

/**
 * An append-only entry in a fulfillment order's attempt log. It is never mutated — the retry/audit trail
 * for every command + carrier webhook the fulfillment processed.
 */
export class FulfillmentAttempt extends Entity<FulfillmentAttemptProps> {
  static create(
    id: UniqueEntityId,
    kind: FulfillmentAttemptKind,
    status: string,
    occurredAt: Date,
  ): FulfillmentAttempt {
    return new FulfillmentAttempt({ kind, status, occurredAt }, id);
  }

  get kind(): FulfillmentAttemptKind {
    return this.props.kind;
  }
  get status(): string {
    return this.props.status;
  }
  get occurredAt(): Date {
    return this.props.occurredAt;
  }
}
