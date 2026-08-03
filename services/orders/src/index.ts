export { wireOrders } from "./composition";
export type { OrdersWiringDeps, WiredOrders } from "./composition";
export { OrderController } from "./interfaces/order.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { Order } from "./domain/order";
export type { OrderStatus } from "./domain/order";
export type { OrderRepository } from "./domain/order-repository";
export {
  PrismaOrderRepository,
  type PrismaOrderRepositoryDeps,
} from "./infrastructure/prisma-order-repository";
export {
  PaymentCapturedConsumer,
  type PaymentCapturedConsumerDeps,
  type PaymentCapturedPayload,
} from "./interfaces/payment-captured.consumer";
export { OrderEventTranslator } from "./infrastructure/order-event-translator";
/** Canonical integration events Orders publishes (runtime-verified by `ordersModule`). */
export { ORDERS_PUBLISHED_EVENTS } from "./infrastructure/order-event-translator";
export type {
  PaymentPort,
  InventoryPort,
  ShippingPort,
  NotificationPort,
} from "./application/ports";
export {
  MarkOrderPaid,
  type MarkOrderPaidDeps,
  type MarkOrderPaidInput,
  type MarkOrderPaidOutput,
} from "./application/mark-order-paid.use-case";
export { AdvanceOrder } from "./application/order-lifecycle.use-cases";
export type { AdvanceOrderInput, OrderStatusOutput } from "./application/order-lifecycle.use-cases";
export { CreateOrderFromCheckout } from "./application/create-order-from-checkout.use-case";
export type {
  CreateOrderFromCheckoutInput,
  CreateOrderFromCheckoutOutput,
} from "./application/create-order-from-checkout.use-case";
export { GetOrder } from "./application/get-order.use-case";
export type { GetOrderDeps, GetOrderOutput } from "./application/get-order.use-case";
export {
  NoopPaymentTruthShadow,
  type PaymentTruthShadowObservation,
  type PaymentTruthShadowPort,
} from "./application/payment-truth-shadow";
