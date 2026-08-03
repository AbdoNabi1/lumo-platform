import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface DeliveryEstimateProps {
  readonly earliestAt: Date;
  readonly latestAt: Date;
}

/** The carrier's estimated delivery window for a shipment (a reference — Shipping calculates no rate/SLA). */
export class DeliveryEstimate extends ValueObject<DeliveryEstimateProps> {
  static create(earliestAt: Date, latestAt: Date): Result<DeliveryEstimate, ValidationError> {
    if (latestAt.getTime() < earliestAt.getTime()) {
      return err(new ValidationError("Invalid delivery estimate", [{ field: "latestAt", message: "must be on or after earliestAt" }]));
    }
    return ok(new DeliveryEstimate({ earliestAt, latestAt }));
  }

  static from(props: DeliveryEstimateProps): DeliveryEstimate {
    return new DeliveryEstimate(props);
  }

  get earliestAt(): Date {
    return this.props.earliestAt;
  }
  get latestAt(): Date {
    return this.props.latestAt;
  }
}
