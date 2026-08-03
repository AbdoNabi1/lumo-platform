import { isValidCurrencyCode, BusinessRuleError, ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface BalanceProps {
  readonly amountMinor: number;
  readonly currency: string;
}

/**
 * A **signed** monetary amount in integer minor units — the computed counterpart to the non-negative
 * kernel `Money`. Used only for derived/computed figures that can legitimately be negative: account
 * balances, trial balances, gross/net profit, cash-flow deltas. Never stored on the append-only
 * ledger (which stores positive `Money` magnitudes with a debit/credit direction).
 */
export class Balance extends ValueObject<BalanceProps> {
  static create(amountMinor: number, currency: string): Result<Balance, ValidationError> {
    const issues: { readonly field: string; readonly message: string }[] = [];
    if (!Number.isInteger(amountMinor)) {
      issues.push({ field: "amountMinor", message: "must be an integer (minor units)" });
    }
    if (!isValidCurrencyCode(currency)) {
      issues.push({ field: "currency", message: "must be a 3-letter ISO-4217 code" });
    }
    if (issues.length > 0) {
      return err(new ValidationError("Invalid balance", issues));
    }
    return ok(new Balance({ amountMinor, currency }));
  }

  static zero(currency: string): Balance {
    if (!isValidCurrencyCode(currency)) {
      throw new BusinessRuleError(`Invalid currency code "${currency}" for Balance.zero`);
    }
    return new Balance({ amountMinor: 0, currency });
  }

  get amountMinor(): number {
    return this.props.amountMinor;
  }

  get currency(): string {
    return this.props.currency;
  }

  plus(other: Balance): Balance {
    this.assertSameCurrency(other);
    return new Balance({
      amountMinor: this.props.amountMinor + other.amountMinor,
      currency: this.props.currency,
    });
  }

  minus(other: Balance): Balance {
    this.assertSameCurrency(other);
    return new Balance({
      amountMinor: this.props.amountMinor - other.amountMinor,
      currency: this.props.currency,
    });
  }

  negate(): Balance {
    return new Balance({ amountMinor: -this.props.amountMinor, currency: this.props.currency });
  }

  get isNegative(): boolean {
    return this.props.amountMinor < 0;
  }

  get isZero(): boolean {
    return this.props.amountMinor === 0;
  }

  private assertSameCurrency(other: Balance): void {
    if (other.currency !== this.props.currency) {
      throw new BusinessRuleError("Cannot operate on balances of different currencies");
    }
  }
}
