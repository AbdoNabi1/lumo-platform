import type { UseCase } from "@platform/application";
import { Money } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";
import type { DomainError } from "@platform/utils";
import type { TaxProfileRepository } from "../domain/repositories";

export interface TaxLineInput {
  readonly quantity: number;
  readonly unitPriceMinor: number;
}

export interface CalculateTaxInput {
  readonly lines: readonly TaxLineInput[];
  /** The jurisdiction to tax against — a country code, matched against `TaxRate.jurisdiction`. */
  readonly jurisdiction: string;
  readonly currency: string;
}

export interface CalculateTaxOutput {
  readonly taxMinor: number;
}

export interface CalculateTaxDeps {
  readonly taxProfiles: TaxProfileRepository;
}

/**
 * Pure read — sums {@link TaxRate.computeTax} (the existing basis-points calculator; ADR-0024) across
 * every active `TaxProfile` rate that applies to the jurisdiction, for every line's subtotal. Every
 * rate comes from `TaxProfile` rows an operator defines via `DefineTaxProfile` — nothing here is a
 * hardcoded percentage. A rate with no `jurisdiction` is treated as a global default (applies
 * everywhere); this is the only "default" — there is no fallback flat rate.
 */
export class CalculateTax implements UseCase<CalculateTaxInput, CalculateTaxOutput, DomainError> {
  constructor(private readonly deps: CalculateTaxDeps) {}

  async execute(input: CalculateTaxInput): Promise<Result<CalculateTaxOutput, DomainError>> {
    const profiles = await this.deps.taxProfiles.findAllActive();
    const applicableRates = profiles
      .flatMap((profile) => profile.rates)
      .filter((rate) => rate.jurisdiction === undefined || rate.jurisdiction === input.jurisdiction);

    let taxMinor = 0;
    for (const line of input.lines) {
      const lineSubtotal = Money.create(line.unitPriceMinor * line.quantity, input.currency);
      if (!lineSubtotal.ok) return err(lineSubtotal.error);
      for (const rate of applicableRates) {
        taxMinor += rate.computeTax(lineSubtotal.value).amountMinor;
      }
    }
    return ok({ taxMinor });
  }
}
