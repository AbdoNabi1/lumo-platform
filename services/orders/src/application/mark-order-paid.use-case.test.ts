import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { InMemoryOutboxStore, OutboxWriter, rootEventContext } from "@platform/messaging";
import { InMemoryOrderRepository } from "../infrastructure/in-memory-order-repository";
import { InMemoryUnitOfWork } from "../infrastructure/in-memory-unit-of-work";
import { OrderEventTranslator } from "../infrastructure/order-event-translator";
import { MarkOrderPaid } from "./mark-order-paid.use-case";
import type { PaymentTruthShadowObservation, PaymentTruthShadowPort } from "./payment-truth-shadow";
import { NoopPaymentTruthShadow } from "./payment-truth-shadow";
import { PlaceOrder } from "./place-order.use-case";

const clock: Clock = { now: () => new Date("2026-07-27T00:00:00.000Z") };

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
  const markOrderPaid = new MarkOrderPaid({
    orders,
    unitOfWork,
    idGenerator,
    clock,
    ...(shadow ? { shadow } : {}),
  });
  return { placeOrder, markOrderPaid };
}

describe("MarkOrderPaid shadow-mode plumbing (Sprint A1 Task 4 — inert by default)", () => {
  it("succeeds identically with no shadow port wired (today's default — no behavior change)", async () => {
    const { placeOrder, markOrderPaid } = wire();
    const placed = await placeOrder.execute({
      customerRef: "customer-1",
      currency: "USD",
      items: [{ productId: "p-1", name: "Toy Wagon", unitPriceAmountMinor: 1999, quantity: 1 }],
      shippingAddress: { line1: "1 Main St", city: "Town", postalCode: "12345", country: "US" },
    });
    if (!placed.ok) throw new Error("setup failed");

    const result = await markOrderPaid.execute({
      orderId: placed.value.orderId,
      paymentRef: "pay-1",
    });

    expect(result.ok).toBe(true);
  });

  it("NoopPaymentTruthShadow.observe is a no-op", () => {
    expect(() => new NoopPaymentTruthShadow().observe()).not.toThrow();
  });

  it("invokes a wired shadow port after a successful completion, without changing the result", async () => {
    const observations: PaymentTruthShadowObservation[] = [];
    const shadow: PaymentTruthShadowPort = { observe: (o) => observations.push(o) };
    const { placeOrder, markOrderPaid } = wire(shadow);
    const placed = await placeOrder.execute({
      customerRef: "customer-1",
      currency: "USD",
      items: [{ productId: "p-1", name: "Toy Wagon", unitPriceAmountMinor: 1999, quantity: 1 }],
      shippingAddress: { line1: "1 Main St", city: "Town", postalCode: "12345", country: "US" },
    });
    if (!placed.ok) throw new Error("setup failed");

    const result = await markOrderPaid.execute({
      orderId: placed.value.orderId,
      paymentRef: "pay-1",
    });

    expect(result.ok).toBe(true);
    expect(observations).toEqual([
      { orderId: placed.value.orderId, paymentRef: "pay-1", resultingStatus: "paid" },
    ]);
  });
});
