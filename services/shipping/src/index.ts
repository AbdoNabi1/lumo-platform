export { wireShipping } from "./composition";
export type { ShippingWiringDeps, WiredShipping } from "./composition";
export { ShippingController } from "./interfaces/shipping.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { Shipment } from "./domain/shipment";
export type { ShipmentStatusValue } from "./domain/value-objects/shipment-status";
export type { ShipmentRepository } from "./domain/shipment-repository";
export {
  PrismaShipmentRepository,
  type PrismaShipmentRepositoryDeps,
} from "./infrastructure/prisma-shipment-repository";
export type {
  FulfillmentPort,
  CarrierProviderPort,
  NotificationPort,
  ProcessedCarrierWebhookStore,
} from "./application/ports";
/** Canonical integration events Shipping publishes (runtime-verified by `shippingModule`). */
export { SHIPPING_PUBLISHED_EVENTS } from "./infrastructure/shipping-event-translator";
export {
  CreateShipment,
  DEFAULT_CARRIER,
  DEFAULT_CARRIER_SERVICE,
  type CreateShipmentDeps,
  type CreateShipmentInput,
  type ShipmentOutput,
} from "./application/create-shipment.use-case";
