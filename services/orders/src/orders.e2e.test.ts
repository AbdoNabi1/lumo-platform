import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireOrders } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}

const clock: Clock = { now: () => new Date("2026-06-30T00:00:00.000Z") };

function wire() {
  return wireOrders({
    serializer: new InMemoryEventSerializer(),
    idGenerator: sequentialIds(),
    clock,
  });
}

const sampleOrder = {
  customerRef: "customer-1",
  currency: "USD",
  items: [
    { productId: "product-1", name: "Toy Wagon", unitPriceAmountMinor: 1500, quantity: 2 },
    { productId: "product-2", name: "Blocks", unitPriceAmountMinor: 500, quantity: 1 },
  ],
  shippingAddress: { line1: "1 Main St", city: "Town", postalCode: "12345", country: "US" },
};

describe("orders (end to end)", () => {
  it("places, pays, and refunds an order, publishing the lifecycle events", async () => {
    const app = wire();

    const placed = await app.orders.place(sampleOrder);
    expect(placed.status).toBe(201);
    const body = placed.body as { orderId: string; orderNumber: string; totalAmountMinor: number };
    expect(body.totalAmountMinor).toBe(3500);
    expect(body.orderNumber).toMatch(/^ORD-/);

    const paid = await app.orders.markPaid({ orderId: body.orderId, paymentRef: "payment-1" });
    expect(paid.status).toBe(200);
    expect((paid.body as { status: string }).status).toBe("paid");

    const refunded = await app.orders.refund({ orderId: body.orderId });
    expect(refunded.status).toBe(200);
    expect((refunded.body as { status: string }).status).toBe("refunded");

    expect(await app.drainOutbox()).toBe(3);
    expect(app.deliveredEventTypes).toEqual([
      "orders.order.placed",
      "orders.order.paid",
      "orders.order.refunded",
    ]);
  });

  it("rejects placing an order with no items (422)", async () => {
    const app = wire();
    const response = await app.orders.place({ ...sampleOrder, items: [] });
    expect(response.status).toBe(422);
  });

  it("returns 404 when paying an unknown order", async () => {
    const app = wire();
    const response = await app.orders.markPaid({ orderId: "missing", paymentRef: "payment-1" });
    expect(response.status).toBe(404);
  });

  it("rejects refunding an unpaid order (409)", async () => {
    const app = wire();
    const placed = await app.orders.place(sampleOrder);
    const orderId = (placed.body as { orderId: string }).orderId;
    const response = await app.orders.refund({ orderId });
    expect(response.status).toBe(409);
  });
});
