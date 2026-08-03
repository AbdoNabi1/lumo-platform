import { BusinessRuleError, type Money } from "@platform/domain";
import type { ExchangeRate } from "../domain/exchange-rate";
import { HistoricalRateResolver } from "./historical-resolvers";

/**
 * Converts `Money` between currencies using the **historical** rate effective on a date (never the
 * current rate — historical reports must reproduce). Same-currency conversion is the identity. Pure
 * and deterministic: all rounding lives in {@link ExchangeRate.convert} (integer round-half-up).
 */
export const CurrencyConverter = {
  convert(amount: Money, toCurrency: string, rates: readonly ExchangeRate[], asOf: Date): Money {
    if (amount.currency === toCurrency) return amount;
    const rate = HistoricalRateResolver.resolve(rates, amount.currency, toCurrency, asOf);
    if (rate === null) {
      throw new BusinessRuleError(
        `No exchange rate for ${amount.currency}->${toCurrency} effective on ${asOf.toISOString()}`,
      );
    }
    return rate.convert(amount);
  },
};
