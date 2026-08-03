import { ValueObject } from "@platform/domain";

/**
 * The payment-intent lifecycle states. `requires_payment` is the legacy saga path (kept for backward
 * compatibility with the payments-captured consumer); the rest are the explicit lifecycle. Status is a
 * closed set of internal states — never external input.
 */
export type PaymentStatusValue =
  | "requires_payment" // legacy
  | "created"
  | "processing"
  | "authorized"
  | "capture_requested"
  | "captured"
  | "failed"
  | "cancelled"
  | "expired"
  | "partially_refunded"
  | "refunded"
  | "closed";

/** Allowed lifecycle transitions (explicit + validated). Terminal: `closed`. */
const TRANSITIONS: Readonly<Record<PaymentStatusValue, readonly PaymentStatusValue[]>> = {
  requires_payment: ["captured", "failed"], // legacy path
  created: ["processing", "authorized", "cancelled", "failed", "expired"],
  processing: ["authorized", "captured", "failed", "cancelled", "expired"],
  authorized: ["capture_requested", "captured", "cancelled", "expired", "failed"],
  capture_requested: ["captured", "failed", "cancelled"],
  captured: ["partially_refunded", "refunded", "closed"],
  partially_refunded: ["partially_refunded", "refunded", "closed"],
  refunded: ["closed"],
  failed: ["processing", "cancelled", "closed"], // retry-safe
  cancelled: ["closed"],
  expired: ["closed"],
  closed: [],
};

export function canTransitionPayment(from: PaymentStatusValue, to: PaymentStatusValue): boolean {
  return TRANSITIONS[from].includes(to);
}

interface PaymentStatusProps {
  readonly value: PaymentStatusValue;
}

/** The lifecycle state of a payment intent. */
export class PaymentStatus extends ValueObject<PaymentStatusProps> {
  static requiresPayment(): PaymentStatus {
    return new PaymentStatus({ value: "requires_payment" });
  }
  static created(): PaymentStatus {
    return new PaymentStatus({ value: "created" });
  }
  static captured(): PaymentStatus {
    return new PaymentStatus({ value: "captured" });
  }
  static failed(): PaymentStatus {
    return new PaymentStatus({ value: "failed" });
  }
  static refunded(): PaymentStatus {
    return new PaymentStatus({ value: "refunded" });
  }

  /** Rehydrates a persisted status value (infrastructure trusts stored data; G-12). */
  static from(value: PaymentStatusValue): PaymentStatus {
    return new PaymentStatus({ value });
  }

  get value(): PaymentStatusValue {
    return this.props.value;
  }

  get isRequiresPayment(): boolean {
    return this.props.value === "requires_payment";
  }

  get isCaptured(): boolean {
    return this.props.value === "captured";
  }
}
