import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

export interface CheckoutAddressProps {
  readonly name: string;
  readonly line1: string;
  readonly city: string;
  readonly postalCode: string;
  readonly country: string;
}

/** A billing/shipping address snapshot captured on the checkout session. */
export class CheckoutAddress extends ValueObject<CheckoutAddressProps> {
  static create(props: CheckoutAddressProps): Result<CheckoutAddress, ValidationError> {
    const issues = (Object.keys(props) as (keyof CheckoutAddressProps)[])
      .filter((k) => props[k].trim().length === 0)
      .map((k) => ({ field: k, message: "must not be empty" }));
    if (issues.length > 0) return err(new ValidationError("Invalid address", issues));
    return ok(new CheckoutAddress(props));
  }

  /** Rehydrates a stored address (trusted data; G-12). */
  static from(props: CheckoutAddressProps): CheckoutAddress {
    return new CheckoutAddress(props);
  }

  get name(): string {
    return this.props.name;
  }
  get line1(): string {
    return this.props.line1;
  }
  get city(): string {
    return this.props.city;
  }
  get postalCode(): string {
    return this.props.postalCode;
  }
  get country(): string {
    return this.props.country;
  }

  toJSON(): CheckoutAddressProps {
    return { ...this.props };
  }
}
