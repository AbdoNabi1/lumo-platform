import type { UseCase } from "@platform/application";
import type { Clock } from "@platform/contracts";
import { ok, type Result } from "@platform/types";
import type { DomainError } from "@platform/utils";
import type { Price } from "../domain/price";
import type { PriceRepository } from "../domain/price-repository";

export interface PriceLineToValidate {
  readonly productId: string;
  readonly unitAmountMinor: number;
}

export interface ValidatePriceLinesInput {
  readonly lines: readonly PriceLineToValidate[];
  readonly currency: string;
}

export interface ValidatePriceLinesOutput {
  readonly valid: boolean;
  readonly issues: readonly string[];
}

export interface ValidatePriceLinesDeps {
  readonly prices: PriceRepository;
  readonly clock: Clock;
}

/** A published price whose effective window (if any) currently covers `now`. */
function isCurrentlyEffective(price: Price, now: Date): boolean {
  if (price.status !== "published") return false;
  if (price.isScheduled(now)) return false;
  if (price.effectiveTo !== undefined && price.effectiveTo.getTime() <= now.getTime()) return false;
  return true;
}

/**
 * Pure read — confirms each line's snapshotted `unitAmountMinor` still matches Pricing's currently
 * effective published price for that product+currency. Pricing owns the numbers (per `Price`'s own
 * doc comment); this only compares, it never changes a price.
 */
export class ValidatePriceLines implements UseCase<
  ValidatePriceLinesInput,
  ValidatePriceLinesOutput,
  DomainError
> {
  constructor(private readonly deps: ValidatePriceLinesDeps) {}

  async execute(
    input: ValidatePriceLinesInput,
  ): Promise<Result<ValidatePriceLinesOutput, DomainError>> {
    const now = this.deps.clock.now();
    const issues: string[] = [];
    for (const line of input.lines) {
      const candidates = await this.deps.prices.findByProduct(line.productId, input.currency);
      const effective = candidates.find((p) => isCurrentlyEffective(p, now));
      if (effective === undefined) {
        issues.push(`no published price for ${line.productId} in ${input.currency}`);
        continue;
      }
      if (effective.amount.amountMinor !== line.unitAmountMinor) {
        issues.push(
          `price mismatch for ${line.productId}: expected ${effective.amount.amountMinor}`,
        );
      }
    }
    return ok({ valid: issues.length === 0, issues });
  }
}
