import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface CouponCodeProps {
  readonly value: string;
}

/** A coupon's redeemable code — normalized to uppercase for case-insensitive matching. */
export class CouponCode extends ValueObject<CouponCodeProps> {
  static create(value: string): Result<CouponCode, ValidationError> {
    const normalized = value.trim().toUpperCase();
    if (normalized.length < 3) {
      return err(
        new ValidationError("Invalid coupon code", [
          { field: "code", message: "must be at least 3 characters" },
        ]),
      );
    }
    return ok(new CouponCode({ value: normalized }));
  }

  static from(value: string): CouponCode {
    return new CouponCode({ value });
  }

  get value(): string {
    return this.props.value;
  }
}
