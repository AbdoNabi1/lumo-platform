import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface ShipmentReferenceProps {
  /** Shipping's own shipment id (opaque to Fulfillment). Fulfillment never learns the carrier — that
   *  is Shipping's exclusive concern (Integration Sprint architecture correction, 2026-07-26); it only
   *  holds the reference it needs to know a shipment exists and was requested. */
  readonly shipmentRef: string;
}

/** A reference to the shipment Shipping created on Fulfillment's request — carrier-agnostic by design. */
export class ShipmentReference extends ValueObject<ShipmentReferenceProps> {
  static create(shipmentRef: string): Result<ShipmentReference, ValidationError> {
    if (shipmentRef.trim().length === 0) {
      return err(
        new ValidationError("Invalid shipment reference", [
          { field: "shipmentRef", message: "required" },
        ]),
      );
    }
    return ok(new ShipmentReference({ shipmentRef: shipmentRef.trim() }));
  }

  static from(shipmentRef: string): ShipmentReference {
    return new ShipmentReference({ shipmentRef });
  }

  get shipmentRef(): string {
    return this.props.shipmentRef;
  }
}

interface TrackingNumberProps {
  readonly value: string;
}

/** A carrier tracking number (a reference — Fulfillment never queries the carrier itself, only via ports). */
export class TrackingNumber extends ValueObject<TrackingNumberProps> {
  static create(value: string): Result<TrackingNumber, ValidationError> {
    if (value.trim().length === 0) {
      return err(
        new ValidationError("Invalid tracking number", [
          { field: "trackingNumber", message: "required" },
        ]),
      );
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
