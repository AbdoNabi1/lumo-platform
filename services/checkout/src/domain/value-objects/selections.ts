import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface ShippingSelectionProps {
  readonly method: string;
  /** Shipping-rate snapshot (minor units) supplied by Shipping — Checkout never computes rates. */
  readonly amountMinor: number;
}

/** A chosen shipping method + its rate snapshot (from Shipping — the source of truth for rates). */
export class ShippingSelection extends ValueObject<ShippingSelectionProps> {
  static create(method: string, amountMinor: number): Result<ShippingSelection, ValidationError> {
    const issues: { readonly field: string; readonly message: string }[] = [];
    if (method.trim().length === 0) issues.push({ field: "method", message: "required" });
    if (!Number.isInteger(amountMinor) || amountMinor < 0) {
      issues.push({ field: "amountMinor", message: "must be a non-negative integer" });
    }
    if (issues.length > 0) return err(new ValidationError("Invalid shipping selection", issues));
    return ok(new ShippingSelection({ method, amountMinor }));
  }

  static from(props: ShippingSelectionProps): ShippingSelection {
    return new ShippingSelection(props);
  }

  get method(): string {
    return this.props.method;
  }
  get amountMinor(): number {
    return this.props.amountMinor;
  }
}

interface PaymentSelectionProps {
  /** The chosen payment method reference (Payments owns the transaction; Checkout only references it). */
  readonly method: string;
}

/** A chosen payment method reference. Checkout never captures payment — it only records the selection. */
export class PaymentSelection extends ValueObject<PaymentSelectionProps> {
  static create(method: string): Result<PaymentSelection, ValidationError> {
    if (method.trim().length === 0) {
      return err(
        new ValidationError("Invalid payment selection", [
          { field: "method", message: "required" },
        ]),
      );
    }
    return ok(new PaymentSelection({ method }));
  }

  static from(props: PaymentSelectionProps): PaymentSelection {
    return new PaymentSelection(props);
  }

  get method(): string {
    return this.props.method;
  }
}
