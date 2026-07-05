import type { InventoryItem } from "./inventory-item";

/** Persistence port for {@link InventoryItem}. Implemented in infrastructure. The optional `tx` scopes the call to the caller's transaction (ADR-0003). */
export interface InventoryItemRepository {
  save(item: InventoryItem, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<InventoryItem | null>;
  /** Looks up the item for a product at a warehouse (the natural key). */
  findByProductAndWarehouse(
    productId: string,
    warehouseId: string,
    tx?: unknown,
  ): Promise<InventoryItem | null>;
}
