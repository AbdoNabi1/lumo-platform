import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface ReturnReasonProps {
  /** Reason code (e.g. `defective`, `wrong_item`, `damaged`, `no_longer_needed`) — a closed vocabulary, config-driven. */
  readonly code: string;
}

/** Why a customer is returning an item — a reference code, never free-text PII. */
export class ReturnReason extends ValueObject<ReturnReasonProps> {
  static create(code: string): Result<ReturnReason, ValidationError> {
    if (code.trim().length === 0) {
      return err(new ValidationError("Invalid return reason", [{ field: "reason", message: "required" }]));
    }
    return ok(new ReturnReason({ code: code.trim() }));
  }

  static from(code: string): ReturnReason {
    return new ReturnReason({ code });
  }

  get code(): string {
    return this.props.code;
  }
}
