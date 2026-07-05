export { wireInventory } from "./composition";
export type { InventoryWiringDeps, WiredInventory } from "./composition";
export { InventoryController } from "./interfaces/inventory.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { InventoryItem } from "./domain/inventory-item";
export type { InventoryItemRepository } from "./domain/inventory-item-repository";
export {
  PrismaInventoryItemRepository,
  type PrismaInventoryItemRepositoryDeps,
} from "./infrastructure/prisma-inventory-item-repository";
