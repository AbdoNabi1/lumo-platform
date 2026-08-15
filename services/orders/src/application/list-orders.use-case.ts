import type { UseCase } from "@platform/application";
import type { CursorPage, Paginated } from "@platform/types";
import { ok, type Result } from "@platform/types";
import type { DomainError } from "@platform/utils";
import type { Order } from "../domain/order";
import type { OrderRepository } from "../domain/order-repository";

export type ListOrdersInput = CursorPage;

export interface ListOrdersDeps {
  readonly orders: OrderRepository;
}

/** Cursor-paginated order listing, most recently placed first — delegates straight to the repository (no search/filter, matching what the current Dashboard consumer needs). */
export class ListOrders implements UseCase<ListOrdersInput, Paginated<Order>, DomainError> {
  private readonly deps: ListOrdersDeps;

  constructor(deps: ListOrdersDeps) {
    this.deps = deps;
  }

  async execute(input: ListOrdersInput): Promise<Result<Paginated<Order>, DomainError>> {
    return ok(await this.deps.orders.list(input));
  }
}
