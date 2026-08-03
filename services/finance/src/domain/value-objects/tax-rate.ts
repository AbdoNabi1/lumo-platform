import { Money, ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

export type TaxKind = "vat" | "gst" | "sales_tax" | "country" | "manual";

const KINDS: readonly TaxKind[] = ["vat", "gst", "sales_tax", "country", "manual"];

interface TaxRateProps {
  readonly kind: TaxKind;
  readonly basisPoints: number; // 2000 = 20.00%
  readonly jurisdiction?: string;
}

/**
 * A tax rate expressed in **basis points** (integer; 2000 = 20%) so tax math stays in integer minor
 * units. `computeTax` rounds half-up on the minor unit, deterministically (no floating drift).
 */
export class TaxRate extends ValueObject<TaxRateProps> {
  static create(
    kind: string,
    basisPoints: number,
    jurisdiction?: string,
  ): Result<TaxRate, ValidationError> {
    const issues: { readonly field: string; readonly message: string }[] = [];
    if (!KINDS.includes(kind as TaxKind)) {
      issues.push({ field: "kind", message: `must be one of ${KINDS.join(", ")}` });
    }
    if (!Number.isInteger(basisPoints) || basisPoints < 0) {
      issues.push({ field: "basisPoints", message: "must be a non-negative integer" });
    }
    if (issues.length > 0) {
      return err(new ValidationError("Invalid tax rate", issues));
    }
    return ok(new TaxRate({ kind: kind as TaxKind, basisPoints, jurisdiction }));
  }

  static from(kind: TaxKind, basisPoints: number, jurisdiction?: string): TaxRate {
    return new TaxRate({ kind, basisPoints, jurisdiction });
  }

  get kind(): TaxKind {
    return this.props.kind;
  }

  get basisPoints(): number {
    return this.props.basisPoints;
  }

  get jurisdiction(): string | undefined {
    return this.props.jurisdiction;
  }

  /**
   * Tax on a (net) amount: round-half-up of `amount * bps / 10000`, same currency. `taxMinor` is
   * always a non-negative integer (both operands are), so the `Money` reconstruction is total.
   */
  computeTax(amount: Money): Money {
    const taxMinor = Math.floor((amount.amountMinor * this.props.basisPoints + 5000) / 10000);
    const tax = Money.create(taxMinor, amount.currency);
    if (!tax.ok) {
      throw tax.error;
    }
    return tax.value;
  }
}
