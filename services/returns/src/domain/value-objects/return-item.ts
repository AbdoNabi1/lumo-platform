import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";
import { ReturnDisposition, type ReturnDispositionValue } from "./return-disposition";
import { ReturnReason } from "./return-reason";

interface ReturnItemProps {
  /** Bare id of the order line being returned (into Orders — never an FK). */
  readonly orderItemRef: string;
  /** Bare id of the product/variant (into Catalog — used by the Inventory restock request). */
  readonly productRef: string;
  readonly quantity: number;
  readonly reason: ReturnReason;
  /** Set at inspection time; drives whether Inventory is asked to restock. */
  readonly disposition: ReturnDisposition | null;
}

/** A single line in a return request — what is coming back and why. Records references + quantity only. */
export class ReturnItem extends ValueObject<ReturnItemProps> {
  static create(orderItemRef: string, productRef: string, quantity: number, reasonCode: string, disposition?: string): Result<ReturnItem, ValidationError> {
    const issues: { readonly field: string; readonly message: string }[] = [];
    if (orderItemRef.trim().length === 0) issues.push({ field: "orderItemRef", message: "required" });
    if (productRef.trim().length === 0) issues.push({ field: "productRef", message: "required" });
    if (!Number.isInteger(quantity) || quantity <= 0) issues.push({ field: "quantity", message: "must be a positive integer" });
    if (issues.length > 0) return err(new ValidationError("Invalid return item", issues));
    const reason = ReturnReason.create(reasonCode);
    if (!reason.ok) return err(reason.error);
    let disp: ReturnDisposition | null = null;
    if (disposition !== undefined) {
      const parsed = ReturnDisposition.create(disposition);
      if (!parsed.ok) return err(parsed.error);
      disp = parsed.value;
    }
    return ok(new ReturnItem({ orderItemRef, productRef, quantity, reason: reason.value, disposition: disp }));
  }

  static from(props: {
    readonly orderItemRef: string;
    readonly productRef: string;
    readonly quantity: number;
    readonly reason: string;
    readonly disposition?: ReturnDispositionValue;
  }): ReturnItem {
    return new ReturnItem({
      orderItemRef: props.orderItemRef,
      productRef: props.productRef,
      quantity: props.quantity,
      reason: ReturnReason.from(props.reason),
      disposition: props.disposition !== undefined ? ReturnDisposition.from(props.disposition) : null,
    });
  }

  get orderItemRef(): string {
    return this.props.orderItemRef;
  }
  get productRef(): string {
    return this.props.productRef;
  }
  get quantity(): number {
    return this.props.quantity;
  }
  get reason(): ReturnReason {
    return this.props.reason;
  }
  get disposition(): ReturnDisposition | null {
    return this.props.disposition;
  }
}
