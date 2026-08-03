export { wireFulfillment } from "./composition";
export type { FulfillmentWiringDeps, WiredFulfillment } from "./composition";
export { FulfillmentController } from "./interfaces/fulfillment.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { FulfillmentOrder } from "./domain/fulfillment-order";
export type { FulfillmentStatusType } from "./domain/fulfillment-order";
export type { FulfillmentOrderRepository } from "./domain/fulfillment-order-repository";
export {
  PrismaFulfillmentOrderRepository,
  type PrismaFulfillmentOrderRepositoryDeps,
} from "./infrastructure/prisma-fulfillment-order-repository";
export type {
  OrdersPort,
  InventoryPort,
  ShippingProviderPort,
  NotificationPort,
  ProcessedCarrierWebhookStore,
} from "./application/ports";
/** Canonical integration events Fulfillment publishes (runtime-verified by `fulfillmentModule`). */
export {
  FULFILLMENT_PUBLISHED_EVENTS,
  FulfillmentEventTranslator,
} from "./infrastructure/fulfillment-event-translator";
export {
  CreateFulfillment,
  type CreateFulfillmentDeps,
  type CreateFulfillmentInput,
  type CreateFulfillmentOutput,
} from "./application/create-fulfillment.use-case";
export {
  OrderPaymentReceivedConsumer,
  type OrderPaymentReceivedConsumerDeps,
  type OrderPaymentReceivedPayload,
} from "./interfaces/order-payment-received.consumer";
/**
 * The Fulfillment `NotificationPort` stub (Integration Sprint). Exported so a consumer composition
 * root can reuse the SAME no-op adapter `wireFulfillment`'s own Prisma slice already uses (per
 * `composition.ts`'s `buildController`, unconditionally, even in production) rather than each
 * caller inventing its own — the real adapter is blocked on a genuine, separately-tracked gap
 * (neither `FulfillmentOrder` nor `Shipment` carries a `customerRef` to notify).
 */
export { InMemoryNotificationPort } from "./infrastructure/in-memory-port-adapters";
