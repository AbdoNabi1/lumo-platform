import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

/** The closed set of disposition decisions for a returned item. */
export type ReturnDispositionValue = "restock" | "discard" | "refurbish" | "return_to_vendor";

const VALUES: ReadonlySet<string> = new Set<ReturnDispositionValue>(["restock", "discard", "refurbish", "return_to_vendor"]);

interface ReturnDispositionProps {
  readonly value: ReturnDispositionValue;
}

/**
 * What happens to a returned item after inspection. `restock` is the only disposition that asks Inventory to
 * add stock back (via the port — Returns moves no stock itself); the rest are recorded decisions only.
 */
export class ReturnDisposition extends ValueObject<ReturnDispositionProps> {
  static create(value: string): Result<ReturnDisposition, ValidationError> {
    if (!VALUES.has(value)) {
      return err(new ValidationError("Invalid disposition", [{ field: "disposition", message: `must be one of ${[...VALUES].join(", ")}` }]));
    }
    return ok(new ReturnDisposition({ value: value as ReturnDispositionValue }));
  }

  static from(value: ReturnDispositionValue): ReturnDisposition {
    return new ReturnDisposition({ value });
  }

  get value(): ReturnDispositionValue {
    return this.props.value;
  }
}
