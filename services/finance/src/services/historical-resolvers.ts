import type { ExchangeRate } from "../domain/exchange-rate";
import type { CogsSnapshot } from "../domain/cogs-snapshot";

/**
 * Picks the **historical** record that was in effect on a given date — the record with the latest
 * `effective*` date at or before `asOf`. Historical costs and rates are immutable, so resolving by
 * date makes every historical financial figure reproducible: a figure computed for a past date always
 * resolves the same snapshot/rate no matter when the computation runs. Pure and offline.
 */
export const HistoricalRateResolver = {
  /**
   * The rate for `from → to` effective on `asOf`. Same-currency is rate 1 (returns `null` so the
   * caller can short-circuit without an identity rate). Returns `null` when no rate is effective yet.
   */
  resolve(
    rates: readonly ExchangeRate[],
    from: string,
    to: string,
    asOf: Date,
  ): ExchangeRate | null {
    if (from === to) return null;
    const at = asOf.getTime();
    let best: ExchangeRate | null = null;
    for (const rate of rates) {
      if (rate.fromCurrency !== from || rate.toCurrency !== to) continue;
      if (rate.effectiveDate.getTime() > at) continue;
      if (best === null || rate.effectiveDate.getTime() > best.effectiveDate.getTime()) {
        best = rate;
      }
    }
    return best;
  },
};

export const HistoricalCostResolver = {
  /**
   * The COGS snapshot for a product/variant effective on `asOf`. A `variantRef` match is preferred
   * over a product-level snapshot; among candidates the latest `effectiveFrom ≤ asOf` wins. Returns
   * `null` when no snapshot is effective yet (the caller decides how to treat unknown cost).
   */
  resolve(
    snapshots: readonly CogsSnapshot[],
    productRef: string,
    variantRef: string | undefined,
    asOf: Date,
  ): CogsSnapshot | null {
    const at = asOf.getTime();
    let best: CogsSnapshot | null = null;
    for (const snapshot of snapshots) {
      if (snapshot.productRef !== productRef) continue;
      if (variantRef !== undefined) {
        // want the variant snapshot; ignore differing variants but allow product-level fallback
        if (snapshot.variantRef !== undefined && snapshot.variantRef !== variantRef) continue;
      } else if (snapshot.variantRef !== undefined) {
        continue;
      }
      if (snapshot.effectiveFrom.getTime() > at) continue;
      if (best === null || isPreferred(snapshot, best, variantRef)) {
        best = snapshot;
      }
    }
    return best;
  },
};

function isPreferred(
  candidate: CogsSnapshot,
  current: CogsSnapshot,
  variantRef: string | undefined,
): boolean {
  // A variant-specific snapshot beats a product-level one when a variant was requested.
  if (variantRef !== undefined) {
    const candIsVariant = candidate.variantRef === variantRef;
    const currIsVariant = current.variantRef === variantRef;
    if (candIsVariant !== currIsVariant) return candIsVariant;
  }
  return candidate.effectiveFrom.getTime() > current.effectiveFrom.getTime();
}
