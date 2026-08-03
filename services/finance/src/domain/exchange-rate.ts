import { AggregateRoot, BusinessRuleError, Money, type UniqueEntityId } from "@platform/domain";

interface ExchangeRateProps {
  readonly fromCurrency: string;
  readonly toCurrency: string;
  readonly rateScaled: number; // rate * 10^scale, integer
  readonly scale: number;
  readonly effectiveDate: Date;
}

export interface NewExchangeRate {
  readonly fromCurrency: string;
  readonly toCurrency: string;
  readonly rateScaled: number;
  readonly scale: number;
  readonly effectiveDate: Date;
}

/**
 * An **immutable historical** FX rate (`from → to`, effective on a date). The rate is an integer
 * `rateScaled` at a fixed `scale` (e.g. 1.0873 = `rateScaled 1087300, scale 6`) so conversion stays
 * in deterministic integer math. Historical rates never change — that is what makes historical
 * financial reports reproducible. There is no mutation API.
 */
export class ExchangeRate extends AggregateRoot<ExchangeRateProps> {
  static create(id: UniqueEntityId, props: NewExchangeRate): ExchangeRate {
    if (!Number.isInteger(props.rateScaled) || props.rateScaled <= 0) {
      throw new BusinessRuleError("Exchange rate must be a positive scaled integer");
    }
    if (!Number.isInteger(props.scale) || props.scale < 0) {
      throw new BusinessRuleError("Exchange rate scale must be a non-negative integer");
    }
    if (props.fromCurrency === props.toCurrency) {
      throw new BusinessRuleError("Exchange rate must be between two different currencies");
    }
    return new ExchangeRate({ ...props }, id);
  }

  static reconstitute(id: UniqueEntityId, props: NewExchangeRate & { version: number }): ExchangeRate {
    return new ExchangeRate(
      {
        fromCurrency: props.fromCurrency,
        toCurrency: props.toCurrency,
        rateScaled: props.rateScaled,
        scale: props.scale,
        effectiveDate: props.effectiveDate,
      },
      id,
      props.version,
    );
  }

  /** Converts an amount in `fromCurrency` to `toCurrency`, round-half-up on the minor unit. */
  convert(amount: Money): Money {
    if (amount.currency !== this.props.fromCurrency) {
      throw new BusinessRuleError(
        `Rate converts ${this.props.fromCurrency}→${this.props.toCurrency}, not ${amount.currency}`,
      );
    }
    const divisor = 10 ** this.props.scale;
    const convertedMinor = Math.floor((amount.amountMinor * this.props.rateScaled + divisor / 2) / divisor);
    const result = Money.create(convertedMinor, this.props.toCurrency);
    if (!result.ok) {
      throw result.error;
    }
    return result.value;
  }

  get fromCurrency(): string {
    return this.props.fromCurrency;
  }

  get toCurrency(): string {
    return this.props.toCurrency;
  }

  get rateScaled(): number {
    return this.props.rateScaled;
  }

  get scale(): number {
    return this.props.scale;
  }

  get effectiveDate(): Date {
    return this.props.effectiveDate;
  }
}
