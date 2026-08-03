import type { UseCase } from "@platform/application";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, ValidationError } from "@platform/utils";
import type { AiForecastPort, FinanceProposal, SecurityPort } from "../ports";
import { authorize } from "./security";
import type { CommandActor } from "./reference-data.commands";

export interface GenerateForecastInput extends CommandActor {
  readonly kind: "cash" | "profit";
  readonly periodKey: string;
  readonly currency: string;
}

export interface GenerateForecastDeps {
  readonly ai: AiForecastPort;
  readonly security: SecurityPort;
}

/**
 * Requests an AI forecast (cash or profit). **Proposes-only** — the AI Platform returns an advisory
 * proposal and this use case never writes finance data (no repository, no outbox, no ledger post). A
 * proposal always carries `applied: false`; acting on it is a separate, human-authorized command.
 * Requires only `finance:read` (reading a forecast is not a mutation).
 */
export class GenerateForecast
  implements UseCase<GenerateForecastInput, FinanceProposal<number>, DomainError>
{
  constructor(private readonly deps: GenerateForecastDeps) {}

  async execute(input: GenerateForecastInput): Promise<Result<FinanceProposal<number>, DomainError>> {
    const authorized = await authorize(this.deps.security, input.subject, "finance.generate_forecast", "finance:read");
    if (!authorized.ok) return err(authorized.error);

    const proposed =
      input.kind === "cash"
        ? await this.deps.ai.proposeCashForecast(input.periodKey, input.currency)
        : await this.deps.ai.proposeProfitForecast(input.periodKey, input.currency);
    if (!proposed.ok) {
      return err(new ValidationError("Forecast unavailable", [{ field: "kind", message: proposed.error.message }]));
    }
    // Defensive invariant: Finance never treats an AI output as applied.
    return ok({ ...proposed.value, applied: false });
  }
}
