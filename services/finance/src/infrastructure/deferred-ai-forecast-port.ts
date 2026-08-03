import { err, type Result } from "@platform/types";
import type { AiForecastPort, FinanceProposal } from "../ports";

/**
 * Placeholder {@link AiForecastPort} for composition until the AI Platform adapter is wired (Sprint 2.5
 * ML is deferred). It is **honest, not faked**: it invents no forecast — every call returns an error so
 * `GenerateForecast` surfaces a clean "forecast unavailable" (422) rather than a fabricated number.
 * Swapping in the real proposes-only adapter is a composition change; no use-case signature changes.
 */
export class DeferredAiForecastPort implements AiForecastPort {
  private unavailable(): Result<never, Error> {
    return err(new Error("AI forecast adapter is not configured (deferred; Sprint 2.5 ML)"));
  }
  async proposeCashForecast(): Promise<Result<FinanceProposal<number>, Error>> {
    return this.unavailable();
  }
  async proposeProfitForecast(): Promise<Result<FinanceProposal<number>, Error>> {
    return this.unavailable();
  }
  async proposeBudget(): Promise<Result<FinanceProposal<number>, Error>> {
    return this.unavailable();
  }
  async proposeExpenseCategory(): Promise<Result<FinanceProposal<string>, Error>> {
    return this.unavailable();
  }
}
