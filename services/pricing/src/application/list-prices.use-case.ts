import type { UseCase } from "@platform/application";
import type { CursorPage, Paginated } from "@platform/types";
import { ok, type Result } from "@platform/types";
import type { DomainError } from "@platform/utils";
import type { Price } from "../domain/price";
import type { PriceRepository } from "../domain/price-repository";

export interface ListPricesInput {
  readonly page?: CursorPage;
}

export interface PriceDto {
  readonly id: string;
  readonly priceListId: string;
  readonly productId: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly compareAtMinor?: number;
  readonly costMinor?: number;
  readonly effectiveFrom?: string;
  readonly effectiveTo?: string;
  readonly taxClassRef?: string;
  readonly status: string;
}

export type ListPricesOutput = Paginated<PriceDto>;

export interface ListPricesDeps {
  readonly prices: PriceRepository;
}

/** Lists prices (read-only, no unit of work) as flat DTOs for external transport. */
export class ListPrices implements UseCase<ListPricesInput, ListPricesOutput, DomainError> {
  private readonly deps: ListPricesDeps;

  constructor(deps: ListPricesDeps) {
    this.deps = deps;
  }

  async execute(input: ListPricesInput): Promise<Result<ListPricesOutput, DomainError>> {
    const page = await this.deps.prices.list(input.page ?? {});
    return ok({
      items: page.items.map(toPriceDto),
      pageInfo: page.pageInfo,
    });
  }
}

function toPriceDto(price: Price): PriceDto {
  return {
    id: price.id.toString(),
    priceListId: price.priceListId,
    productId: price.product.value,
    amountMinor: price.amount.amountMinor,
    currency: price.amount.currency,
    ...(price.compareAt ? { compareAtMinor: price.compareAt.amountMinor } : {}),
    ...(price.cost ? { costMinor: price.cost.amountMinor } : {}),
    ...(price.effectiveFrom ? { effectiveFrom: price.effectiveFrom.toISOString() } : {}),
    ...(price.effectiveTo ? { effectiveTo: price.effectiveTo.toISOString() } : {}),
    ...(price.taxClassRef ? { taxClassRef: price.taxClassRef } : {}),
    status: price.status,
  };
}
