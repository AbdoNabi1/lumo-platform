import type { Clock, IdGenerator } from "@platform/contracts";
import type { EventSerializer } from "@platform/domain-events";
import { PrismaOutboxStore, PrismaUnitOfWork, type Database } from "@platform/db";
import {
  InMemoryEventBus,
  InMemoryEventPublisher,
  InMemoryOutboxStore,
  OutboxRelay,
  OutboxWriter,
  rootEventContext,
  type Subscriber,
} from "@platform/messaging";
import type { TransactionalUnitOfWork } from "@platform/repository";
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
import type { OrderRepository } from "./domain/order-repository";
import { InMemoryOrderRepository } from "./infrastructure/in-memory-order-repository";
import {
  InMemoryInventoryPort,
  InMemoryNotificationPort,
  InMemoryPaymentPort,
  InMemoryShippingPort,
} from "./infrastructure/in-memory-port-adapters";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { OrderEventTranslator } from "./infrastructure/order-event-translator";
import { PrismaOrderRepository } from "./infrastructure/prisma-order-repository";
import { OrderController } from "./interfaces/order.controller";
import type { NotificationPort } from "./application/ports";

export interface OrdersWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Phase 6A / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
  /**
   * Real cross-context adapter for {@link NotificationPort} (Integration Sprint). Composed at the
   * app layer only. Omitted ⇒ `InMemoryNotificationPort` (local dev / tests only).
   */
  readonly notifications?: NotificationPort;
}

export interface WiredOrders {
  readonly orders: OrderController;
  /**
   * The typed, machine-consumable command surface for a cross-context orchestrator (the purchase
   * saga) — see `WiredPromotions.queries`'s doc comment (`@platform/promotions`) for why this is
   * separate from `orders`.
   */
  readonly activities: {
    readonly createOrderFromCheckout: CreateOrderFromCheckout;
    readonly markOrderPaid: MarkOrderPaid;
    /**
     * `createOrderFromCheckout` opens the CHECKOUT-DRIVEN lifecycle (status `created`), not the
     * legacy `placed` path `markOrderPaid` expects — a saga marking a checkout-created order paid
     * must drive it through `advanceOrder` (`created` → `awaiting_payment` → `payment_received`),
     * the same generic transition mechanism `OrderController.advanceOrder` already exposes.
     */
    readonly advanceOrder: AdvanceOrder;
  };
  /** The typed, machine-consumable read surface for OTHER contexts' consumers (e.g. a Shipping event
   *  needing the order's `customerRef` to notify — see `WiredPromotions.queries`'s doc comment). */
  readonly queries: { readonly getOrder: GetOrder };
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Builds the order controller from a repository + unit of work + outbound port stubs. */
function buildController(
  orders: OrderRepository,
  unitOfWork: TransactionalUnitOfWork<unknown>,
  deps: OrdersWiringDeps,
): {
  controller: OrderController;
  createOrderFromCheckout: CreateOrderFromCheckout;
  markOrderPaid: MarkOrderPaid;
  advanceOrder: AdvanceOrder;
  getOrder: GetOrder;
} {
  const shared = { orders, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };
  const notifications = deps.notifications ?? new InMemoryNotificationPort();
  const lifecycle = { ...shared, notifications };
  const createOrderFromCheckout = new CreateOrderFromCheckout(lifecycle);
  const markOrderPaid = new MarkOrderPaid(shared);
  const advanceOrder = new AdvanceOrder(lifecycle);
  const getOrder = new GetOrder({ orders });
  const controller = new OrderController({
    placeOrder: new PlaceOrder(shared),
    markOrderPaid,
    refundOrder: new RefundOrder(shared),
    createFromCheckout: createOrderFromCheckout,
    advanceOrder,
    requestPaymentCapture: new RequestPaymentCapture({
      ...lifecycle,
      payments: new InMemoryPaymentPort(deps.idGenerator),
    }),
    requestFulfillment: new RequestFulfillment({
      ...lifecycle,
      inventory: new InMemoryInventoryPort(),
      shipping: new InMemoryShippingPort(deps.idGenerator),
    }),
  });
  return { controller, createOrderFromCheckout, markOrderPaid, advanceOrder, getOrder };
}

/** Composition root for the Orders context. Prisma slice when `prisma` is present; else in-memory. */
export function wireOrders(deps: OrdersWiringDeps): WiredOrders {
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) {
      throw new Error("wireOrders: tenantId is required when prisma is provided (ADR-0008).");
    }
    const outbox = new OutboxWriter({
      store: new PrismaOutboxStore(deps.prisma),
      translator: new OrderEventTranslator(),
      serializer: deps.serializer,
      clock: deps.clock,
      producer: "orders",
    });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const orders = new PrismaOrderRepository({ prisma: deps.prisma, outbox, context, tenantId });
    const unitOfWork = new PrismaUnitOfWork(deps.prisma);
    const { controller, createOrderFromCheckout, markOrderPaid, advanceOrder, getOrder } =
      buildController(orders, unitOfWork, deps);
    return {
      orders: controller,
      activities: { createOrderFromCheckout, markOrderPaid, advanceOrder },
      queries: { getOrder },
      drainOutbox: async () => 0,
      deliveredEventTypes: [],
    };
  }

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
  const { controller, createOrderFromCheckout, markOrderPaid, advanceOrder, getOrder } =
    buildController(orders, new InMemoryUnitOfWork(), deps);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of [
    "orders.order.placed.v1",
    "orders.order.paid.v1",
    "orders.order.refunded.v1",
    "orders.order.created.v1",
    "orders.order.confirmed.v1",
    "orders.order.cancelled.v1",
    "orders.order.payment_requested.v1",
    "orders.order.payment_received.v1",
    "orders.order.payment_failed.v1",
    "orders.order.fulfillment_requested.v1",
    "orders.order.fulfilled.v1",
    "orders.order.delivered.v1",
    "orders.order.return_requested.v1",
    "orders.order.returned.v1",
    "orders.order.refund_requested.v1",
    "orders.order.closed.v1",
  ]) {
    bus.subscribe(type, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    orders: controller,
    activities: { createOrderFromCheckout, markOrderPaid, advanceOrder },
    queries: { getOrder },
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
