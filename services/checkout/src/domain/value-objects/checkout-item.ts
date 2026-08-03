import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface CheckoutItemProps {
  readonly productRef: string;
  readonly quantity: number;
  /** Unit-price snapshot (minor units) captured from Pricing — Checkout never prices. */
  readonly unitPriceMinor: number;
  /** Available-stock snapshot captured from Inventory — Checkout never reads stock itself. */
  readonly inventoryAvailable?: number;
}

/**
 * A checkout line — a Cart line copied as a snapshot at checkout time: a product reference, quantity,
 * and the pricing/inventory snapshots supplied by Pricing/Inventory. Checkout stores these; it computes
 * neither price nor availability.
 */
export class CheckoutItem extends ValueObject<CheckoutItemProps> {
  static create(props: CheckoutItemProps): Result<CheckoutItem, ValidationError> {
    const issues: { readonly field: string; readonly message: string }[] = [];
    if (props.productRef.trim().length === 0)
      issues.push({ field: "productRef", message: "required" });
    if (!Number.isInteger(props.quantity) || props.quantity <= 0) {
      issues.push({ field: "quantity", message: "must be a positive integer" });
    }
    if (!Number.isInteger(props.unitPriceMinor) || props.unitPriceMinor < 0) {
      issues.push({ field: "unitPriceMinor", message: "must be a non-negative integer" });
    }
    if (issues.length > 0) return err(new ValidationError("Invalid checkout item", issues));
    return ok(new CheckoutItem(props));
  }

  /** Rehydrates a stored line (trusted data; G-12). */
  static from(props: CheckoutItemProps): CheckoutItem {
    return new CheckoutItem(props);
  }

  get productRef(): string {
    return this.props.productRef;
  }
  get quantity(): number {
    return this.props.quantity;
  }
  get unitPriceMinor(): number {
    return this.props.unitPriceMinor;
  }
  get inventoryAvailable(): number | undefined {
    return this.props.inventoryAvailable;
  }
  get lineTotalMinor(): number {
    return this.props.unitPriceMinor * this.props.quantity;
  }
}
