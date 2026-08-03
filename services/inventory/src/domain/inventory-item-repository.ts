import type { CursorPage, Paginated } from "@platform/types";
import type { InventoryItem } from "./inventory-item";

/**
 * Persistence port for {@link InventoryItem}. Implemented in infrastructure. The optional `tx` scopes
 * the call to the caller's transaction (ADR-0003). `list` reuses `@platform/repository`'s cursor
 * pagination (Sprint 7.0 gap-only enrichment). No `delete`/`search`: an inventory item is stock
 * accounting, not a catalog-style browsable entity — see `docs/platform/COMMERCE_MODEL.md`.
 */
export interface InventoryItemRepository {
  save(item: InventoryItem, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<InventoryItem | null>;
  /** Looks up the item for a product at a warehouse (the natural key). */
  findByProductAndWarehouse(
    productId: string,
    warehouseId: string,
    tx?: unknown,
  ): Promise<InventoryItem | null>;
  /** Every item row for a product, across all warehouses (stock-availability aggregation). */
  findByProduct(productId: string, tx?: unknown): Promise<readonly InventoryItem[]>;
  list(page: CursorPage, tx?: unknown): Promise<Paginated<InventoryItem>>;
  /**
   * Looks up the item owning an existing reservation by `(itemId, reference)` — scaffolding for
   * A3's saga-activity idempotency (Sprint A0 precondition). Returns the item so a caller can
   * inspect its live reservation set for the matching entry rather than blindly re-reserving on a
   * retried call. Not yet wired into any use case.
   */
  findByReservationReference(
    itemId: string,
    reference: string,
    tx?: unknown,
  ): Promise<InventoryItem | null>;
}
