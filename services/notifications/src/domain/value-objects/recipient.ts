import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface RecipientProps {
  /** Bare id of the recipient in Identity (into Identity — never an FK; Identity owns customer data). */
  readonly recipientRef: string;
  /**
   * An opaque, channel-specific destination handle/token the provider resolves at send time (a device-token
   * ref, a contact handle, a webhook target ref). **Never raw contact PII** — the real email/phone is resolved
   * by the provider adapter from `recipientRef` (ADR-0006 PII minimization).
   */
  readonly destinationRef?: string;
}

/** Who a notification is addressed to — references only, never raw contact PII (Identity owns customer data). */
export class Recipient extends ValueObject<RecipientProps> {
  static create(recipientRef: string, destinationRef?: string): Result<Recipient, ValidationError> {
    if (recipientRef.trim().length === 0) {
      return err(
        new ValidationError("Invalid recipient", [{ field: "recipientRef", message: "required" }]),
      );
    }
    return ok(
      new Recipient({
        recipientRef: recipientRef.trim(),
        ...(destinationRef !== undefined ? { destinationRef } : {}),
      }),
    );
  }

  static from(props: RecipientProps): Recipient {
    return new Recipient(props);
  }

  get recipientRef(): string {
    return this.props.recipientRef;
  }
  get destinationRef(): string | undefined {
    return this.props.destinationRef;
  }
}
