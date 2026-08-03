import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface ShippingLabelProps {
  /** The carrier's label id/reference (returned by the carrier provider port). */
  readonly labelId: string;
  /** The tracking number the carrier issued alongside the label. */
  readonly trackingNumber: string;
  /** Optional label format (e.g. `pdf`, `zpl`) — a hint, never the label bytes or any rate/cost. */
  readonly format?: string;
}

/**
 * A reference to a purchased carrier shipping label. Shipping stores the label id + tracking number only —
 * never the label bytes, never a rate/cost, never any address/PII (labels are fetched from the carrier via a
 * port when needed).
 */
export class ShippingLabel extends ValueObject<ShippingLabelProps> {
  static create(labelId: string, trackingNumber: string, format?: string): Result<ShippingLabel, ValidationError> {
    const issues: { readonly field: string; readonly message: string }[] = [];
    if (labelId.trim().length === 0) issues.push({ field: "labelId", message: "required" });
    if (trackingNumber.trim().length === 0) issues.push({ field: "trackingNumber", message: "required" });
    if (issues.length > 0) return err(new ValidationError("Invalid shipping label", issues));
    return ok(new ShippingLabel({ labelId: labelId.trim(), trackingNumber: trackingNumber.trim(), ...(format !== undefined ? { format } : {}) }));
  }

  static from(props: ShippingLabelProps): ShippingLabel {
    return new ShippingLabel(props);
  }

  get labelId(): string {
    return this.props.labelId;
  }
  get trackingNumber(): string {
    return this.props.trackingNumber;
  }
  get format(): string | undefined {
    return this.props.format;
  }
}
