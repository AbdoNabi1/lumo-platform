import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { InMemoryOutboxStore, OutboxWriter, rootEventContext } from "@platform/messaging";
import { MarkOrderPaid } from "./mark-order-paid.use-case";
import { PlaceOrder } from "./place-order.use-case";
import { InMemoryOrderRepository } from "../infrastructure/in-memory-order-repository";
import { InMemoryUnitOfWork } from "../infrastructure/in-memory-unit-of-work";
import { OrderEventTranslator } from "../infrastructure/order-event-translator";
import type { PaymentTruthShadowObservation, PaymentTruthShadowPort } from "./payment-truth-shadow";

const clock: Clock = { now: () => new Date("2026-07-05T00:00:00.000Z") };

function sequentialIds(): IdGenerator {
  let n = 0;
  return { generate: () => `id-${(n += 1)}` };
}

function wire(shadow?: PaymentTruthShadowPort) {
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
  const placeOrder = new PlaceOrder({ orders, unitOfWork, idGenerator, clock });
  const markOrderPaid = new MarkOrderPaid({ orders, unitOfWork, idGenerator, clock, shadow });
  return { placeOrder, markOrderPaid };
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

describe("MarkOrderPaid (Sprint A1 — Payment Truth Foundation)", () => {
  it("succeeds without a shadow port wired (default, no behavior change)", async () => {
    const { placeOrder, markOrderPaid } = wire();
    const orderId = await placeAnOrder(placeOrder);

    const result = await markOrderPaid.execute({ orderId, paymentRef: "payment-1" });

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.status).toBe("paid");
  });

  it("calls the shadow port's observe exactly once after a successful completePayment", async () => {
    const observations: PaymentTruthShadowObservation[] = [];
    const shadow: PaymentTruthShadowPort = { observe: (o) => observations.push(o) };
    const { placeOrder, markOrderPaid } = wire(shadow);
    const orderId = await placeAnOrder(placeOrder);

    await markOrderPaid.execute({ orderId, paymentRef: "payment-1" });

    expect(observations).toHaveLength(1);
    expect(observations[0]).toEqual({ orderId, paymentRef: "payment-1", resultingStatus: "paid" });
  });

  it("never calls the shadow port when completePayment fails", async () => {
    const observations: PaymentTruthShadowObservation[] = [];
    const shadow: PaymentTruthShadowPort = { observe: (o) => observations.push(o) };
    const { markOrderPaid } = wire(shadow);

    const result = await markOrderPaid.execute({
      orderId: "missing-order",
      paymentRef: "payment-1",
    });

    expect(result.ok).toBe(false);
    expect(observations).toHaveLength(0);
  });
});
