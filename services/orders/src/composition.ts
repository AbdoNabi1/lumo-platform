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
import { MarkOrderPaid } from "./application/mark-order-paid.use-case";
import { PlaceOrder } from "./application/place-order.use-case";
import { RefundOrder } from "./application/refund-order.use-case";
import { InMemoryOrderRepository } from "./infrastructure/in-memory-order-repository";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { OrderEventTranslator } from "./infrastructure/order-event-translator";
import { OrderController } from "./interfaces/order.controller";

export interface OrdersWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface WiredOrders {
  readonly orders: OrderController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Composition root for the Orders context — wires the slice with in-memory adapters. */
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
    }),
    refundOrder: new RefundOrder({
      orders,
      unitOfWork,
      idGenerator: deps.idGenerator,
      clock: deps.clock,
    }),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  bus.subscribe("orders.order.placed.v1", sink);
  bus.subscribe("orders.order.paid.v1", sink);
  bus.subscribe("orders.order.refunded.v1", sink);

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
