import { type Money, ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

export type CostComponentKind =
  | "product"
  | "variant"
  | "supplier"
  | "import"
  | "shipping"
  | "packaging"
  | "manufacturing"
  | "warehouse";

const KINDS: readonly CostComponentKind[] = [
  "product",
  "variant",
  "supplier",
  "import",
  "shipping",
  "packaging",
  "manufacturing",
  "warehouse",
];

interface CostComponentProps {
  readonly kind: CostComponentKind;
  readonly amount: Money;
}

/** One line of a COGS snapshot — e.g. `supplier = 12.00`, `shipping = 1.50`. */
export class CostComponent extends ValueObject<CostComponentProps> {
  static create(kind: string, amount: Money): Result<CostComponent, ValidationError> {
    if (!KINDS.includes(kind as CostComponentKind)) {
      return err(
        new ValidationError("Invalid cost component", [
          { field: "kind", message: `must be one of ${KINDS.join(", ")}` },
        ]),
      );
    }
    return ok(new CostComponent({ kind: kind as CostComponentKind, amount }));
  }

  static from(kind: CostComponentKind, amount: Money): CostComponent {
    return new CostComponent({ kind, amount });
  }

  get kind(): CostComponentKind {
    return this.props.kind;
  }

  get amount(): Money {
    return this.props.amount;
  }
}
