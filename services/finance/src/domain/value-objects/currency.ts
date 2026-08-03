import { isValidCurrencyCode, ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface CurrencyProps {
  readonly code: string;
}

/**
 * ISO-4217 currency code (3 upper-case letters). Finance carries its own `Currency` VO — the shared
 * kernel `Money` takes a plain `string` code (D-030), so the context validates the code once here and
 * threads it through the ledger, exchange rates and reporting currency.
 */
export class Currency extends ValueObject<CurrencyProps> {
  static create(code: string): Result<Currency, ValidationError> {
    if (!isValidCurrencyCode(code)) {
      return err(
        new ValidationError("Invalid currency", [
          { field: "currency", message: "must be a 3-letter ISO-4217 code" },
        ]),
      );
    }
    return ok(new Currency({ code }));
  }

  /** Rehydrates a persisted code (infrastructure trusts stored data; G-12). */
  static from(code: string): Currency {
    return new Currency({ code });
  }

  get code(): string {
    return this.props.code;
  }

  override toString(): string {
    return this.props.code;
  }
}
