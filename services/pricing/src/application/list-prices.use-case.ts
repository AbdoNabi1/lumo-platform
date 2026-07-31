import type { UseCase } from "@platform/application";
import type { CursorPage } from "@platform/types";
import { ok, type Result } from "@platform/types";
import type { DomainError } from "@platform/utils";
import type { Price } from "../domain/price";
import type { PriceRepository } from "../domain/price-repository";

export interface ListPricesDeps {
  readonly prices: PriceRepository;
}

/** Cursor-paginated listing of prices (Sprint 7.0: generic list, no dedicated report names this use-case). */
export class ListPrices implements UseCase<
  CursorPage,
  {
    readonly items: readonly Price[];
    readonly hasNextPage: boolean;
    readonly endCursor: string | null;
  },
  DomainError
> {
  private readonly deps: ListPricesDeps;

  constructor(deps: ListPricesDeps) {
    this.deps = deps;
  }

  async execute(
    input: CursorPage,
  ): Promise<
    Result<
      {
        readonly items: readonly Price[];
        readonly hasNextPage: boolean;
        readonly endCursor: string | null;
      },
      DomainError
    >
  > {
    const page = await this.deps.prices.list(input);
    return ok({
      items: page.items,
      hasNextPage: page.pageInfo.hasNextPage,
      endCursor: page.pageInfo.endCursor,
    });
  }
}
