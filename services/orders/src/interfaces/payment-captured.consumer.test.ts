import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import type { IntegrationEvent } from "@platform/domain-events";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { InMemoryOutboxStore, OutboxWriter, rootEventContext } from "@platform/messaging";
import { NotFoundError, type Logger } from "@platform/utils";
import { AdvanceOrder } from "../application/order-lifecycle.use-cases";
import { CreateOrderFromCheckout } from "../application/create-order-from-checkout.use-case";
import { MarkOrderPaid } from "../application/mark-order-paid.use-case";
import { PlaceOrder } from "../application/place-order.use-case";
import { InMemoryNotificationPort } from "../infrastructure/in-memory-port-adapters";
import { InMemoryOrderRepository } from "../infrastructure/in-memory-order-repository";
import { InMemoryUnitOfWork } from "../infrastructure/in-memory-unit-of-work";
import { OrderEventTranslator } from "../infrastructure/order-event-translator";
import { PaymentCapturedConsumer, type PaymentCapturedPayload } from "./payment-captured.consumer";

const clock: Clock = { now: () => new Date("2026-07-05T00:00:00.000Z") };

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

function wire() {
  const idGenerator = sequentialIds();
  const outbox = new OutboxWriter({
    store: new InMemoryOutboxStore(),
    translator: new OrderEventTranslator(),
    serializer: new InMemoryEventSerializer(),
    clock,
    producer: "orders",
  });
  const orders = new InMemoryOrderRepository({ outbox, context: rootEventContext(idGenerator) });
  const unitOfWork = new InMemoryUnitOfWork();
  const notifications = new InMemoryNotificationPort();
  const placeOrder = new PlaceOrder({ orders, unitOfWork, idGenerator, clock });
  const createFromCheckout = new CreateOrderFromCheckout({
    orders,
    unitOfWork,
    idGenerator,
    clock,
    notifications,
  });
  const advanceOrder = new AdvanceOrder({ orders, unitOfWork, idGenerator, clock, notifications });
  const markOrderPaid = new MarkOrderPaid({ orders, unitOfWork, idGenerator, clock });
  const consumer = new PaymentCapturedConsumer({ markOrderPaid, logger: silentLogger() });
  return { placeOrder, createFromCheckout, advanceOrder, consumer, orders };
}

function capturedEvent(
  orderId: string,
  messageId = "msg-1",
): IntegrationEvent<PaymentCapturedPayload> {
  return {
    messageId,
    type: "payments.payment_intent.captured",
    eventVersion: 1,
    aggregateId: "intent-1",
    aggregateType: "payment_intent",
    occurredAt: "2026-07-05T00:00:00.000Z",
    correlationId: "corr-1",
    causationId: "cause-1",
    payload: { orderRef: orderId, amountMinor: 3998, currency: "USD" },
    metadata: {},
  };
}

async function placeAnOrder(placeOrder: PlaceOrder): Promise<string> {
  const placed = await placeOrder.execute({
    customerRef: "customer-1",
    currency: "USD",
    items: [{ productId: "p-1", name: "Toy Wagon", unitPriceAmountMinor: 1999, quantity: 2 }],
    shippingAddress: { line1: "1 Main St", city: "Town", postalCode: "12345", country: "US" },
  });
  if (!placed.ok) throw new Error("setup failed");
  return placed.value.orderId;
}

/** Mirrors what `RuntimePurchaseSagaActivities.placeOrder` does: create-from-checkout, then
 *  advance to `awaiting_payment` (the saga's own second `advanceOrder` call to `payment_received`
 *  is deliberately NOT replayed here — these tests exercise the OTHER, Kafka-driven authoritative
 *  path reaching the same state, per Sprint A1). */
async function placeACheckoutOrderAwaitingPayment(
  createFromCheckout: CreateOrderFromCheckout,
  advanceOrder: AdvanceOrder,
): Promise<string> {
  const created = await createFromCheckout.execute({
    checkoutRef: "checkout-1",
    customerRef: "customer-1",
    currency: "USD",
    items: [{ productRef: "p-1", name: "Toy Wagon", unitPriceMinor: 1999, quantity: 2 }],
    shippingAddress: { line1: "1 Main St", city: "Town", postalCode: "12345", country: "US" },
  });
  if (!created.ok) throw new Error("setup failed");
  const advanced = await advanceOrder.execute({
    orderId: created.value.orderId,
    to: "awaiting_payment",
  });
  if (!advanced.ok) throw new Error("setup failed");
  return created.value.orderId;
}

describe("PaymentCapturedConsumer (first real cross-context flow)", () => {
  it("marks the order paid through the application layer", async () => {
    const { placeOrder, consumer, orders } = wire();
    const orderId = await placeAnOrder(placeOrder);

    await consumer.handle(capturedEvent(orderId));

    const order = await orders.findById(orderId);
    expect(order?.status).toBe("paid");
  });

  it("treats a duplicate capture (order already paid) as idempotent success", async () => {
    const { placeOrder, consumer, orders } = wire();
    const orderId = await placeAnOrder(placeOrder);
    await consumer.handle(capturedEvent(orderId, "msg-1"));

    await expect(consumer.handle(capturedEvent(orderId, "msg-2"))).resolves.toBeUndefined();

    expect((await orders.findById(orderId))?.status).toBe("paid");
  });

  it("throws NotFound for an unknown order (retryable cross-context race)", async () => {
    const { consumer } = wire();
    await expect(consumer.handle(capturedEvent("missing-order"))).rejects.toBeInstanceOf(
      NotFoundError,
    );
  });

  it("throws on a capture after refund (genuine anomaly → DLQ, never swallowed)", async () => {
    const { placeOrder, consumer, orders } = wire();
    const orderId = await placeAnOrder(placeOrder);
    await consumer.handle(capturedEvent(orderId, "msg-1"));
    const order = await orders.findById(orderId);
    order?.refund({ canRefund: (status) => status === "paid" }, "evt-r", clock.now());
    if (order) await orders.save(order);

    await expect(consumer.handle(capturedEvent(orderId, "msg-3"))).rejects.toThrow(/refunded/);
  });

  describe("checkout/saga-lifecycle orders (Sprint A1 — Payment Truth Foundation)", () => {
    it("legally marks a saga-created order (awaiting_payment) paid via payment_received", async () => {
      const { createFromCheckout, advanceOrder, consumer, orders } = wire();
      const orderId = await placeACheckoutOrderAwaitingPayment(createFromCheckout, advanceOrder);

      await consumer.handle(capturedEvent(orderId));

      expect((await orders.findById(orderId))?.status).toBe("payment_received");
    });

    it("treats a duplicate capture for an already payment_received saga order as idempotent success", async () => {
      const { createFromCheckout, advanceOrder, consumer, orders } = wire();
      const orderId = await placeACheckoutOrderAwaitingPayment(createFromCheckout, advanceOrder);
      await consumer.handle(capturedEvent(orderId, "msg-1"));

      await expect(consumer.handle(capturedEvent(orderId, "msg-2"))).resolves.toBeUndefined();

      expect((await orders.findById(orderId))?.status).toBe("payment_received");
    });

    it("throws (genuine anomaly) for a capture arriving before the order reached an awaiting-payment status", async () => {
      const { createFromCheckout, consumer, orders } = wire();
      const created = await createFromCheckout.execute({
        checkoutRef: "checkout-2",
        customerRef: "customer-1",
        currency: "USD",
        items: [{ productRef: "p-1", name: "Toy Wagon", unitPriceMinor: 1999, quantity: 2 }],
        shippingAddress: { line1: "1 Main St", city: "Town", postalCode: "12345", country: "US" },
      });
      if (!created.ok) throw new Error("setup failed");

      await expect(consumer.handle(capturedEvent(created.value.orderId))).rejects.toThrow(
        /from status "created"/,
      );
      expect((await orders.findById(created.value.orderId))?.status).toBe("created");
    });
  });
});
