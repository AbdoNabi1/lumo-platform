import type { Clock, IdGenerator } from "@platform/contracts";
import type { EventSerializer } from "@platform/domain-events";
import {
  InMemoryEventBus,
  InMemoryEventPublisher,
  InMemoryOutboxStore,
  OutboxRelay,
  OutboxWriter,
  rootEventContext,
  type Subscriber,
} from "@platform/messaging";
import { CreateOrderFromCheckout } from "./application/create-order-from-checkout.use-case";
import { GetOrder } from "./application/get-order.use-case";
import { MarkOrderPaid } from "./application/mark-order-paid.use-case";
import {
  AdvanceOrder,
  RequestFulfillment,
  RequestPaymentCapture,
} from "./application/order-lifecycle.use-cases";
import { PlaceOrder } from "./application/place-order.use-case";
import { RefundOrder } from "./application/refund-order.use-case";
import type { PaymentVerificationPort } from "./application/ports";
import { InMemoryOrderRepository } from "./infrastructure/in-memory-order-repository";
import {
  InMemoryInventoryAdapter,
  InMemoryNotificationAdapter,
  InMemoryPaymentAdapter,
  InMemoryPaymentVerificationAdapter,
  InMemoryShippingAdapter,
} from "./infrastructure/in-memory-port-adapters";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import {
  ORDERS_PUBLISHED_EVENTS,
  OrderEventTranslator,
} from "./infrastructure/order-event-translator";
import { OrderController } from "./interfaces/order.controller";

export interface OrdersWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /**
   * Gates the admin backoffice `markOrderPaid` action against Payments (Sprint A1 Task 5).
   * Defaults to `InMemoryPaymentVerificationAdapter` (always verifies — no behavior change for
   * existing callers); production composition (`apps/runtime`) supplies a real, Prisma-backed
   * check.
   */
  readonly paymentVerification?: PaymentVerificationPort;
}

export interface WiredOrders {
  readonly orders: OrderController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/**
 * Composition root for the Orders context — wires the slice with in-memory adapters, including
 * offline stubs for the 4 outbound ports (production swaps these for the Payments/Inventory/
 * Shipping/Notifications adapters, or the ADR-0012 saga's own activities).
 */
export function wireOrders(deps: OrdersWiringDeps): WiredOrders {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new OrderEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "orders",
  });
  const context = rootEventContext(deps.idGenerator);

  const orders = new InMemoryOrderRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();

  const paymentPort = new InMemoryPaymentAdapter();
  const inventoryPort = new InMemoryInventoryAdapter();
  const shippingPort = new InMemoryShippingAdapter();
  const notifications = new InMemoryNotificationAdapter();
  const paymentVerification = deps.paymentVerification ?? new InMemoryPaymentVerificationAdapter();

  const controller = new OrderController({
    placeOrder: new PlaceOrder({
      orders,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    markOrderPaid: new MarkOrderPaid({
      orders,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
      paymentVerification,
    }),
    refundOrder: new RefundOrder({
      orders,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    createOrderFromCheckout: new CreateOrderFromCheckout({
      orders,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
    advanceOrder: new AdvanceOrder({
      orders,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
      notifications,
    }),
    requestPaymentCapture: new RequestPaymentCapture({
      orders,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
      paymentPort,
      notifications,
    }),
    requestFulfillment: new RequestFulfillment({
      orders,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
      inventoryPort,
      shippingPort,
      notifications,
    }),
    getOrder: new GetOrder({ orders }),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const eventType of ORDERS_PUBLISHED_EVENTS) {
    bus.subscribe(`${eventType}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    orders: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
