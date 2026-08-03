import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface LoyaltyPointProps {
  readonly amount: number;
}

/** A non-negative whole-number quantity of loyalty points (the wallet's unit — never money). */
export class LoyaltyPoint extends ValueObject<LoyaltyPointProps> {
  static create(amount: number): Result<LoyaltyPoint, ValidationError> {
    if (!Number.isInteger(amount) || amount < 0) {
      return err(new ValidationError("Invalid points", [{ field: "points", message: "must be a non-negative integer" }]));
    }
    return ok(new LoyaltyPoint({ amount }));
  }

  static zero(): LoyaltyPoint {
    return new LoyaltyPoint({ amount: 0 });
  }

  static from(amount: number): LoyaltyPoint {
    return new LoyaltyPoint({ amount });
  }

  plus(other: LoyaltyPoint): LoyaltyPoint {
    return new LoyaltyPoint({ amount: this.props.amount + other.amount });
  }

  minus(other: LoyaltyPoint): LoyaltyPoint {
    return new LoyaltyPoint({ amount: this.props.amount - other.amount });
  }

  isLessThan(other: LoyaltyPoint): boolean {
    return this.props.amount < other.amount;
  }

  get amount(): number {
    return this.props.amount;
  }
}
