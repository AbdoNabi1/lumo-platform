export { wireReturns } from "./composition";
export type { ReturnsWiringDeps, WiredReturns } from "./composition";
export { ReturnsController } from "./interfaces/returns.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { ReturnRequest } from "./domain/return-request";
export type { ReturnStatusValue } from "./domain/value-objects/return-status";
export type { ReturnRequestRepository } from "./domain/return-request-repository";
export {
  PrismaReturnRequestRepository,
  type PrismaReturnRequestRepositoryDeps,
} from "./infrastructure/prisma-return-request-repository";
export type {
  OrdersPort,
  InventoryPort,
  PaymentsPort,
  ShippingPort,
  NotificationPort,
  ProcessedWarehouseCallbackStore,
} from "./application/ports";
/** Canonical integration events Returns publishes (runtime-verified by `returnsModule`). */
export { RETURNS_PUBLISHED_EVENTS } from "./infrastructure/returns-event-translator";
