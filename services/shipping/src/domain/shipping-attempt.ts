import { Entity, type UniqueEntityId } from "@platform/domain";

/** The kind of a shipping attempt recorded in the append-only attempt log. */
export type ShippingAttemptKind = "transition" | "label" | "tracking" | "carrier" | "carrier_webhook";

interface ShippingAttemptProps {
  readonly kind: ShippingAttemptKind;
  /** The resulting status (or the canonical event/webhook kind) — the attempt outcome. */
  readonly status: string;
  readonly occurredAt: Date;
}

/**
 * An append-only entry in a shipment's attempt log. Never mutated — the retry/audit trail for every command,
 * carrier interaction and carrier webhook the shipment processed (retry-safe evidence).
 */
export class ShippingAttempt extends Entity<ShippingAttemptProps> {
  static create(id: UniqueEntityId, kind: ShippingAttemptKind, status: string, occurredAt: Date): ShippingAttempt {
    return new ShippingAttempt({ kind, status, occurredAt }, id);
  }

  get kind(): ShippingAttemptKind {
    return this.props.kind;
  }
  get status(): string {
    return this.props.status;
  }
  get occurredAt(): Date {
    return this.props.occurredAt;
  }
}
