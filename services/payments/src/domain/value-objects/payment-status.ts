import { ValueObject } from "@platform/domain";

export type PaymentStatusValue = "requires_payment" | "captured" | "failed" | "refunded";

interface PaymentStatusProps {
  readonly value: PaymentStatusValue;
}

/** The lifecycle state of a payment intent (a closed set of internal states; not external input). */
export class PaymentStatus extends ValueObject<PaymentStatusProps> {
  static requiresPayment(): PaymentStatus {
    return new PaymentStatus({ value: "requires_payment" });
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
