import type { UseCase } from "@platform/application";
import type { IdGenerator } from "@platform/contracts";
import { Money, ProductRef, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, ValidationError } from "@platform/utils";
import { Price, type NewPrice } from "../domain/price";
import type { PriceRepository } from "../domain/price-repository";

export interface CreatePriceInput {
  readonly priceListId: string;
  readonly productId: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly compareAtMinor?: number;
  readonly costMinor?: number;
  /** ISO-8601 effective window bounds (optional; a future `effectiveFrom` schedules the price). */
  readonly effectiveFrom?: string;
  readonly effectiveTo?: string;
  readonly taxClassRef?: string;
}

export interface CreatePriceOutput {
  readonly id: string;
}

export interface CreatePriceDeps {
  readonly prices: PriceRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
}

function parseDate(
  value: string | undefined,
  field: string,
): Result<Date | undefined, ValidationError> {
  if (value === undefined) return ok(undefined);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return err(
      new ValidationError("Invalid price", [{ field, message: "must be an ISO-8601 date" }]),
    );
  }
  return ok(date);
}

/** Creates a price for a product within a price list (base + optional compare-at/cost, window, tax class). */
export class CreatePrice implements UseCase<CreatePriceInput, CreatePriceOutput, DomainError> {
  private readonly deps: CreatePriceDeps;

  constructor(deps: CreatePriceDeps) {
    this.deps = deps;
  }

  async execute(input: CreatePriceInput): Promise<Result<CreatePriceOutput, DomainError>> {
    const product = ProductRef.create(input.productId);
    if (!product.ok) return err(product.error);
    const amount = Money.create(input.amountMinor, input.currency);
    if (!amount.ok) return err(amount.error);

    let compareAt: Money | undefined;
    if (input.compareAtMinor !== undefined) {
      const r = Money.create(input.compareAtMinor, input.currency);
      if (!r.ok) return err(r.error);
      compareAt = r.value;
    }
    let cost: Money | undefined;
    if (input.costMinor !== undefined) {
      const r = Money.create(input.costMinor, input.currency);
      if (!r.ok) return err(r.error);
      cost = r.value;
    }
    const from = parseDate(input.effectiveFrom, "effectiveFrom");
    if (!from.ok) return err(from.error);
    const to = parseDate(input.effectiveTo, "effectiveTo");
    if (!to.ok) return err(to.error);

    const params: NewPrice = {
      amount: amount.value,
      ...(compareAt ? { compareAt } : {}),
      ...(cost ? { cost } : {}),
      ...(from.value ? { effectiveFrom: from.value } : {}),
      ...(to.value ? { effectiveTo: to.value } : {}),
      ...(input.taxClassRef ? { taxClassRef: input.taxClassRef } : {}),
    };

    return this.deps.unitOfWork.run<Result<CreatePriceOutput, DomainError>>(async (tx) => {
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      const price = Price.create(id, input.priceListId, product.value, params);
      if (!price.ok) return err(price.error);
      await this.deps.prices.save(price.value, tx);
      return ok({ id: id.toString() });
    });
  }
}
