import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface ShipmentPackageProps {
  readonly reference: string;
  /** Optional weight snapshot (grams) — recorded, never used to calculate a shipping cost (that is Shipping). */
  readonly weightGrams?: number;
  /** Product refs packed in this parcel (a subset of the fulfillment's items). */
  readonly itemRefs: readonly string[];
}

/** A physical parcel within a shipment. Fulfillment records what was packed; it prices nothing. */
export class ShipmentPackage extends ValueObject<ShipmentPackageProps> {
  static create(
    reference: string,
    itemRefs: readonly string[],
    weightGrams?: number,
  ): Result<ShipmentPackage, ValidationError> {
    const issues: { readonly field: string; readonly message: string }[] = [];
    if (reference.trim().length === 0) issues.push({ field: "reference", message: "required" });
    if (itemRefs.length === 0)
      issues.push({ field: "itemRefs", message: "at least one item is required" });
    if (weightGrams !== undefined && (!Number.isInteger(weightGrams) || weightGrams < 0)) {
      issues.push({ field: "weightGrams", message: "must be a non-negative integer" });
    }
    if (issues.length > 0) return err(new ValidationError("Invalid shipment package", issues));
    return ok(
      new ShipmentPackage({
        reference,
        itemRefs: [...itemRefs],
        ...(weightGrams !== undefined ? { weightGrams } : {}),
      }),
    );
  }

  static from(props: ShipmentPackageProps): ShipmentPackage {
    return new ShipmentPackage({ ...props, itemRefs: [...props.itemRefs] });
  }

  get reference(): string {
    return this.props.reference;
  }
  get weightGrams(): number | undefined {
    return this.props.weightGrams;
  }
  get itemRefs(): readonly string[] {
    return this.props.itemRefs;
  }
}
