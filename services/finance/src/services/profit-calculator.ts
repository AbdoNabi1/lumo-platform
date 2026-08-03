import { BusinessRuleError, type Money } from "@platform/domain";
import { Balance } from "../domain/value-objects/balance";

export interface ProfitInputs {
  readonly currency: string;
  readonly revenue: Money;
  readonly refunds?: Money;
  readonly discounts?: Money;
  readonly cogs?: Money;
  readonly fees?: Money;
  readonly marketingSpend?: Money;
  readonly operatingExpenses?: Money;
}

export interface ProfitResult {
  readonly currency: string;
  readonly netRevenue: Balance; // revenue − refunds − discounts
  readonly grossProfit: Balance; // netRevenue − cogs − fees
  readonly netProfit: Balance; // grossProfit − marketingSpend − operatingExpenses
}

/**
 * Aggregates the ledger's monetary figures into the **base** profit amounts that the Finance read
 * models expose:
 *
 *   net revenue  = revenue − refunds − discounts
 *   gross profit = net revenue − COGS − fees
 *   net profit   = gross profit − marketing spend − operating expenses
 *
 * These are signed {@link Balance}s (profit may be negative). This service computes **amounts only** —
 * the derived KPIs (gross/net/operating/contribution margin, EBIT/EBITDA, ROAS/MER/CAC, LTV:CAC) are
 * Analytics semantic-layer `MetricDefinition`s (D-064) over these figures and are deliberately **not**
 * duplicated here. Pure and offline.
 */
export const ProfitCalculator = {
  calculate(inputs: ProfitInputs): ProfitResult {
    const { currency } = inputs;
    assertCurrency(currency, inputs);

    const signed = (m?: Money): Balance =>
      m ? unwrap(Balance.create(m.amountMinor, currency)) : Balance.zero(currency);

    const netRevenue = signed(inputs.revenue)
      .minus(signed(inputs.refunds))
      .minus(signed(inputs.discounts));
    const grossProfit = netRevenue.minus(signed(inputs.cogs)).minus(signed(inputs.fees));
    const netProfit = grossProfit
      .minus(signed(inputs.marketingSpend))
      .minus(signed(inputs.operatingExpenses));

    return { currency, netRevenue, grossProfit, netProfit };
  },
};

function assertCurrency(currency: string, inputs: ProfitInputs): void {
  const parts: (Money | undefined)[] = [
    inputs.revenue,
    inputs.refunds,
    inputs.discounts,
    inputs.cogs,
    inputs.fees,
    inputs.marketingSpend,
    inputs.operatingExpenses,
  ];
  for (const part of parts) {
    if (part && part.currency !== currency) {
      throw new BusinessRuleError(
        `Profit input currency ${part.currency} != reporting currency ${currency}`,
      );
    }
  }
}

function unwrap(r: { ok: boolean; value?: Balance; error?: Error }): Balance {
  if (!r.ok || r.value === undefined) throw r.error ?? new Error("invalid balance");
  return r.value;
}
