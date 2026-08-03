export { wireInventory } from "./composition";
export type { InventoryWiringDeps, WiredInventory } from "./composition";
export { InventoryController } from "./interfaces/inventory.controller";
export { WarehouseController } from "./interfaces/warehouse.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { InventoryItem } from "./domain/inventory-item";
export { Warehouse } from "./domain/warehouse";
export type { InventoryItemRepository } from "./domain/inventory-item-repository";
export type {
  InventoryItemDto,
  ListInventoryItemsInput,
  ListInventoryItemsOutput,
} from "./application/list-inventory-items.use-case";
export { CheckAvailability } from "./application/check-availability.use-case";
export type {
  CheckAvailabilityInput,
  CheckAvailabilityOutput,
  ProductAvailability,
  WarehouseAvailability,
} from "./application/check-availability.use-case";
export { ReserveStock } from "./application/reserve-stock.use-case";
export type { ReserveStockInput, ReserveStockOutput } from "./application/reserve-stock.use-case";
export { ReleaseReservation } from "./application/release-reservation.use-case";
export type { ReleaseReservationInput } from "./application/release-reservation.use-case";
export { CommitReservation } from "./application/commit-reservation.use-case";
export type { CommitReservationInput } from "./application/commit-reservation.use-case";
export type { WarehouseRepository } from "./domain/warehouse-repository";
export {
  PrismaInventoryItemRepository,
  type PrismaInventoryItemRepositoryDeps,
} from "./infrastructure/prisma-inventory-item-repository";
export {
  PrismaWarehouseRepository,
  type PrismaWarehouseRepositoryDeps,
} from "./infrastructure/prisma-warehouse-repository";
/** Canonical integration events Inventory publishes (runtime-verified by `inventoryModule`). */
export { INVENTORY_PUBLISHED_EVENTS } from "./infrastructure/inventory-event-translator";
