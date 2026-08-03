import type { UseCase } from "@platform/application";
import type { CursorPage, Paginated } from "@platform/types";
import { ok, type Result } from "@platform/types";
import type { DomainError } from "@platform/utils";
import type { InventoryItem } from "../domain/inventory-item";
import type { InventoryItemRepository } from "../domain/inventory-item-repository";

export interface ListInventoryItemsInput {
  readonly page?: CursorPage;
}

export interface InventoryItemDto {
  readonly id: string;
  readonly productId: string;
  readonly warehouseId: string;
  readonly onHand: number;
  readonly reserved: number;
  readonly available: number;
}

export type ListInventoryItemsOutput = Paginated<InventoryItemDto>;

export interface ListInventoryItemsDeps {
  readonly items: InventoryItemRepository;
}

/** Lists inventory items (read-only) as flat DTOs for external transport. */
export class ListInventoryItems implements UseCase<
  ListInventoryItemsInput,
  ListInventoryItemsOutput,
  DomainError
> {
  private readonly deps: ListInventoryItemsDeps;

  constructor(deps: ListInventoryItemsDeps) {
    this.deps = deps;
  }

  async execute(
    input: ListInventoryItemsInput,
  ): Promise<Result<ListInventoryItemsOutput, DomainError>> {
    const page = await this.deps.items.list(input.page ?? {});
    return ok({
      items: page.items.map(toInventoryItemDto),
      pageInfo: page.pageInfo,
    });
  }
}

function toInventoryItemDto(item: InventoryItem): InventoryItemDto {
  return {
    id: item.id.toString(),
    productId: item.product.value,
    warehouseId: item.warehouseId.value,
    onHand: item.stockLevel.onHand,
    reserved: item.stockLevel.reserved,
    available: item.stockLevel.available,
  };
}
