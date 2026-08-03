import { Money } from "@platform/domain";
import type { TaxRate } from "../domain/value-objects/tax-rate";
import type { TaxProfile } from "../domain/tax-profile";

export interface TaxLine {
  readonly kind: string;
  readonly basisPoints: number;
  readonly jurisdiction?: string;
  readonly taxMinor: number;
}

export interface TaxResult {
  readonly currency: string;
  readonly taxableMinor: number;
  readonly totalTax: Money;
  readonly lines: readonly TaxLine[];
}

/**
 * Computes tax on a net amount from a set of {@link TaxRate}s (or a {@link TaxProfile}). Each rate is
 * applied to the **net** amount independently (rates do not compound) and rounded half-up on the minor
 * unit inside {@link TaxRate.computeTax}, so results are deterministic. Pure and offline.
 */
export const TaxCalculator = {
  calculate(net: Money, rates: readonly TaxRate[]): TaxResult {
    let totalTax = Money.zero(net.currency);
    const lines: TaxLine[] = [];
    for (const rate of rates) {
      const tax = rate.computeTax(net);
      totalTax = totalTax.plus(tax);
      lines.push({
        kind: rate.kind,
        basisPoints: rate.basisPoints,
        jurisdiction: rate.jurisdiction,
        taxMinor: tax.amountMinor,
      });
    }
    return { currency: net.currency, taxableMinor: net.amountMinor, totalTax, lines };
  },

  fromProfile(net: Money, profile: TaxProfile): TaxResult {
    return TaxCalculator.calculate(net, profile.rates);
  },
};
