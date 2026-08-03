import type { UseCase } from "@platform/application";
import { ok, type Result } from "@platform/types";
import type { DomainError } from "@platform/utils";
import type { ShippingRateCardRepository } from "../domain/repositories";

export interface QuoteShippingRatesInput {
  readonly jurisdiction: string;
  readonly currency: string;
}

export interface ShippingRateOption {
  readonly method: string;
  readonly amountMinor: number;
}

export interface QuoteShippingRatesOutput {
  readonly options: readonly ShippingRateOption[];
}

export interface QuoteShippingRatesDeps {
  readonly shippingRateCards: ShippingRateCardRepository;
}

/**
 * Pure read — every configured rate (from active `ShippingRateCard`s) applicable to a jurisdiction
 * and currency, as method/amount options. Finance owns the money (mirrors {@link CalculateTax});
 * Shipping (services/shipping) only ever consumes the chosen option, never computes one. A rate
 * with no `jurisdiction` is a global default, same convention as `CalculateTax`'s tax rates.
 */
export class QuoteShippingRates
  implements UseCase<QuoteShippingRatesInput, QuoteShippingRatesOutput, DomainError>
{
  constructor(private readonly deps: QuoteShippingRatesDeps) {}

  async execute(input: QuoteShippingRatesInput): Promise<Result<QuoteShippingRatesOutput, DomainError>> {
    const cards = await this.deps.shippingRateCards.findAllActive();
    const options = cards
      .flatMap((card) => card.rates)
      .filter(
        (rate) =>
          rate.currency === input.currency &&
          (rate.jurisdiction === undefined || rate.jurisdiction === input.jurisdiction),
      )
      .map((rate) => ({ method: rate.method, amountMinor: rate.amountMinor }));
    return ok({ options });
  }
}
