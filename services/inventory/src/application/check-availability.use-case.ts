import type { UseCase } from "@platform/application";
import { ok, type Result } from "@platform/types";
import type { DomainError } from "@platform/utils";
import type { InventoryItemRepository } from "../domain/inventory-item-repository";

export interface CheckAvailabilityInput {
  readonly productIds: readonly string[];
}

export interface WarehouseAvailability {
  readonly warehouseId: string;
  readonly available: number;
}

export interface ProductAvailability {
  readonly productId: string;
  /** Sum of `available` (onHand - reserved) across every warehouse carrying this product. */
  readonly available: number;
  /** Per-warehouse breakdown — a reservation activity picks one from here (Inventory owns no routing rule). */
  readonly byWarehouse: readonly WarehouseAvailability[];
}

export interface CheckAvailabilityOutput {
  readonly availability: readonly ProductAvailability[];
}

export interface CheckAvailabilityDeps {
  readonly items: InventoryItemRepository;
}

/**
 * Pure read — the cross-warehouse available-stock aggregate for a set of products. No reservation,
 * no mutation, no domain event. This is the fact another context (e.g. Checkout) is entitled to
 * ask Inventory; the warehouse a fulfillment ultimately picks from is a separate (Fulfillment-owned)
 * concern, not decided here.
 */
export class CheckAvailability implements UseCase<
  CheckAvailabilityInput,
  CheckAvailabilityOutput,
  DomainError
> {
  constructor(private readonly deps: CheckAvailabilityDeps) {}

  async execute(
    input: CheckAvailabilityInput,
  ): Promise<Result<CheckAvailabilityOutput, DomainError>> {
    const availability: ProductAvailability[] = [];
    for (const productId of input.productIds) {
      const items = await this.deps.items.findByProduct(productId);
      const byWarehouse = items.map((item) => ({
        warehouseId: item.warehouseId.value,
        available: item.stockLevel.available,
      }));
      const available = byWarehouse.reduce((sum, w) => sum + w.available, 0);
      availability.push({ productId, available, byWarehouse });
    }
    return ok({ availability });
  }
}
