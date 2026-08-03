import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface TrackingNumberProps {
  readonly value: string;
}

/** A carrier tracking number (a reference — Shipping reads carrier state only through the carrier port). */
export class TrackingNumber extends ValueObject<TrackingNumberProps> {
  static create(value: string): Result<TrackingNumber, ValidationError> {
    if (value.trim().length === 0) {
      return err(new ValidationError("Invalid tracking number", [{ field: "trackingNumber", message: "required" }]));
    }
    return ok(new TrackingNumber({ value: value.trim() }));
  }

  static from(value: string): TrackingNumber {
    return new TrackingNumber({ value });
  }

  get value(): string {
    return this.props.value;
  }
}
