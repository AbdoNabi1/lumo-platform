import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface CarrierProps {
  /** Provider-agnostic carrier code (e.g. `ups`, `dhl`, `fedex`) — carrier choice is composition/config. */
  readonly code: string;
}

/** The carrier a shipment travels with. A reference/code only — no provider SDK or logic lives in the domain. */
export class Carrier extends ValueObject<CarrierProps> {
  static create(code: string): Result<Carrier, ValidationError> {
    if (code.trim().length === 0) {
      return err(new ValidationError("Invalid carrier", [{ field: "carrier", message: "required" }]));
    }
    return ok(new Carrier({ code: code.trim() }));
  }

  static from(code: string): Carrier {
    return new Carrier({ code });
  }

  get code(): string {
    return this.props.code;
  }
}

interface CarrierServiceProps {
  /** Service-level code within the carrier (e.g. `ground`, `express`, `next_day`). */
  readonly code: string;
}

/** The carrier service level chosen for a shipment (a reference; Shipping computes no rate from it). */
export class CarrierService extends ValueObject<CarrierServiceProps> {
  static create(code: string): Result<CarrierService, ValidationError> {
    if (code.trim().length === 0) {
      return err(new ValidationError("Invalid carrier service", [{ field: "service", message: "required" }]));
    }
    return ok(new CarrierService({ code: code.trim() }));
  }

  static from(code: string): CarrierService {
    return new CarrierService({ code });
  }

  get code(): string {
    return this.props.code;
  }
}
