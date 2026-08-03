import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface ShippingRateProps {
  readonly method: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly jurisdiction?: string;
}

/**
 * A named shipping charge for a method (e.g. "standard"/"express"), optionally scoped to a
 * jurisdiction. Config/DB-driven reference data — never a formula, never carrier-computed (Finance
 * owns money; mirrors {@link TaxRate}'s role for tax). `amountMinor` is an integer minor-unit amount,
 * same convention as every other monetary value in the platform.
 */
export class ShippingRate extends ValueObject<ShippingRateProps> {
  static create(
    method: string,
    amountMinor: number,
    currency: string,
    jurisdiction?: string,
  ): Result<ShippingRate, ValidationError> {
    const issues: { readonly field: string; readonly message: string }[] = [];
    if (method.trim().length === 0) issues.push({ field: "method", message: "must not be empty" });
    if (!Number.isInteger(amountMinor) || amountMinor < 0) {
      issues.push({ field: "amountMinor", message: "must be a non-negative integer" });
    }
    if (!/^[A-Z]{3}$/.test(currency)) issues.push({ field: "currency", message: "must be a 3-letter ISO code" });
    if (issues.length > 0) return err(new ValidationError("Invalid shipping rate", issues));
    return ok(new ShippingRate({ method, amountMinor, currency, jurisdiction }));
  }

  static from(method: string, amountMinor: number, currency: string, jurisdiction?: string): ShippingRate {
    return new ShippingRate({ method, amountMinor, currency, jurisdiction });
  }

  get method(): string {
    return this.props.method;
  }
  get amountMinor(): number {
    return this.props.amountMinor;
  }
  get currency(): string {
    return this.props.currency;
  }
  get jurisdiction(): string | undefined {
    return this.props.jurisdiction;
  }
}
