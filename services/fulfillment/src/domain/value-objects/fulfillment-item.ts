import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface FulfillmentItemProps {
  /** Bare product/variant reference (snapshot from Orders — no live Catalog/Inventory reference). */
  readonly productRef: string;
  readonly quantity: number;
}

/** A line to be fulfilled: a product reference + quantity, snapshotted from the order. */
export class FulfillmentItem extends ValueObject<FulfillmentItemProps> {
  static create(productRef: string, quantity: number): Result<FulfillmentItem, ValidationError> {
    const issues: { readonly field: string; readonly message: string }[] = [];
    if (productRef.trim().length === 0) issues.push({ field: "productRef", message: "required" });
    if (!Number.isInteger(quantity) || quantity <= 0)
      issues.push({ field: "quantity", message: "must be a positive integer" });
    if (issues.length > 0) return err(new ValidationError("Invalid fulfillment item", issues));
    return ok(new FulfillmentItem({ productRef, quantity }));
  }

  static from(props: FulfillmentItemProps): FulfillmentItem {
    return new FulfillmentItem(props);
  }

  get productRef(): string {
    return this.props.productRef;
  }
  get quantity(): number {
    return this.props.quantity;
  }
}
