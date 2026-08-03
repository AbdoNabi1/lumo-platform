import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface RatingProps {
  readonly value: number;
}

/** A 1–5 star product rating. */
export class Rating extends ValueObject<RatingProps> {
  static create(value: number): Result<Rating, ValidationError> {
    if (!Number.isInteger(value) || value < 1 || value > 5) {
      return err(new ValidationError("Invalid rating", [{ field: "rating", message: "must be an integer 1-5" }]));
    }
    return ok(new Rating({ value }));
  }

  static from(value: number): Rating {
    return new Rating({ value });
  }

  get value(): number {
    return this.props.value;
  }
}
