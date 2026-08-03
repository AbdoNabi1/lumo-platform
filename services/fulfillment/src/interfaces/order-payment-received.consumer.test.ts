import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import type { IntegrationEvent } from "@platform/domain-events";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import {
  InMemoryEventBus,
  InMemoryEventPublisher,
  InMemoryOutboxStore,
  OutboxRelay,
  OutboxWriter,
  rootEventContext,
  type Subscriber,
} from "@platform/messaging";
import { ValidationError, type Logger } from "@platform/utils";
import { CreateFulfillment } from "../application/create-fulfillment.use-case";
import {
  FULFILLMENT_PUBLISHED_EVENTS,
  FulfillmentEventTranslator,
} from "../infrastructure/fulfillment-event-translator";
import { InMemoryFulfillmentOrderRepository } from "../infrastructure/in-memory-fulfillment-order-repository";
import { InMemoryNotificationPort } from "../infrastructure/in-memory-port-adapters";
import { InMemoryUnitOfWork } from "../infrastructure/in-memory-unit-of-work";
import {
  OrderPaymentReceivedConsumer,
  type OrderPaymentReceivedPayload,
} from "./order-payment-received.consumer";

const clock: Clock = { now: () => new Date("2026-07-26T00:00:00.000Z") };

function sequentialIds(): IdGenerator {
  let n = 0;
  return { generate: () => `id-${(n += 1)}` };
}

function silentLogger(): Logger {
  const log: Logger = {
    debug: () => undefined,
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
    child: () => log,
  };
  return log;
}

/** Same bus+relay shape `wireFulfillment`'s own in-memory branch uses, so the test proves the real
 *  side effect (a delivered `fulfillment.order.created` event) rather than guessing an internal id. */
function wire() {
  const idGenerator = sequentialIds();
  const outboxStore = new InMemoryOutboxStore();
  const outbox = new OutboxWriter({
    store: outboxStore,
    translator: new FulfillmentEventTranslator(),
    serializer: new InMemoryEventSerializer(),
    clock,
    producer: "fulfillment",
  });
  const fulfillments = new InMemoryFulfillmentOrderRepository({
    outbox,
    context: rootEventContext(idGenerator),
  });
  const createFulfillment = new CreateFulfillment({
    fulfillments,
    unitOfWork: new InMemoryUnitOfWork(),
    idGenerator,
    clock,
    notifications: new InMemoryNotificationPort(),
  });
  const consumer = new OrderPaymentReceivedConsumer({ createFulfillment, logger: silentLogger() });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of FULFILLMENT_PUBLISHED_EVENTS) bus.subscribe(`${type}.v1`, sink);
  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock,
  });

  return { consumer, fulfillments, delivered, drainOutbox: () => relay.drainOnce() };
}

function paymentReceivedEvent(
  orderId: string,
  items: OrderPaymentReceivedPayload["items"],
  messageId = "msg-1",
): IntegrationEvent<OrderPaymentReceivedPayload> {
  return {
    messageId,
    type: "orders.order.payment_received",
    eventVersion: 1,
    aggregateId: orderId,
    aggregateType: "order",
    occurredAt: "2026-07-26T00:00:00.000Z",
    correlationId: "corr-1",
    causationId: "cause-1",
    payload: { orderId, orderNumber: "ORD-1", items },
    metadata: {},
  };
}

describe("OrderPaymentReceivedConsumer (Customer Purchase Flow, Fulfillment leg)", () => {
  it("creates a fulfillment order from the event's line snapshots", async () => {
    const { consumer, delivered, drainOutbox } = wire();

    await consumer.handle(paymentReceivedEvent("order-1", [{ productRef: "p-1", quantity: 2 }]));
    await drainOutbox();

    expect(delivered).toContain("fulfillment.order.created");
  });

  it("throws on invalid input (e.g. an order with no lines) so the runtime retries/dead-letters it", async () => {
    const { consumer } = wire();

    await expect(consumer.handle(paymentReceivedEvent("order-2", []))).rejects.toBeInstanceOf(
      ValidationError,
    );
  });
});
