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

const checkoutSnapshot = {
  checkoutRef: "checkout-1",
  customerRef: "customer-1",
  currency: "USD",
  items: [{ productRef: "product-1", name: "Toy Wagon", unitPriceMinor: 1500, quantity: 2 }],
  shippingAddress: { line1: "1 Main St", city: "Town", postalCode: "12345", country: "US" },
  billingAddress: { line1: "1 Main St", city: "Town", postalCode: "12345", country: "US" },
  totals: {
    subtotalMinor: 3000,
    taxMinor: 300,
    shippingMinor: 500,
    discountMinor: 0,
    grandTotalMinor: 3800,
  },
};

describe("orders lifecycle (from checkout snapshot)", () => {
  it("creates from checkout, then advances through the validated lifecycle emitting canonical events", async () => {
    const app = wire();

    const created = await app.orders.createFromCheckout(checkoutSnapshot);
    expect(created.status).toBe(201);
    const orderId = (created.body as { orderId: string; grandTotalMinor: number }).orderId;
    expect((created.body as { grandTotalMinor: number }).grandTotalMinor).toBe(3800); // from the totals snapshot

    expect((await app.orders.advance({ orderId, to: "confirmed" })).status).toBe(200);
    expect((await app.orders.requestPayment({ orderId })).status).toBe(200); // → payment_requested (via Payments port)
    expect(
      (await app.orders.advance({ orderId, to: "payment_received", paymentRef: "pay-x" })).status,
    ).toBe(200);
    expect((await app.orders.requestFulfillment({ orderId })).status).toBe(200); // → fulfillment_requested (Inventory + Shipping ports)
    expect((await app.orders.advance({ orderId, to: "fulfilled" })).status).toBe(200);
    expect((await app.orders.advance({ orderId, to: "delivered" })).status).toBe(200);
    const closed = await app.orders.advance({ orderId, to: "closed" });
    expect((closed.body as { status: string }).status).toBe("closed");

    // An illegal transition is rejected by the aggregate's transition table (409).
    expect((await app.orders.advance({ orderId, to: "confirmed" })).status).toBe(409);

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toEqual(
      expect.arrayContaining([
        "orders.order.created",
        "orders.order.confirmed",
        "orders.order.payment_requested",
        "orders.order.payment_received",
        "orders.order.fulfillment_requested",
        "orders.order.fulfilled",
        "orders.order.delivered",
        "orders.order.closed",
      ]),
    );
  });

  it("rejects an invalid transition from created (409)", async () => {
    const app = wire();
    const created = await app.orders.createFromCheckout(checkoutSnapshot);
    const orderId = (created.body as { orderId: string }).orderId;
    expect((await app.orders.advance({ orderId, to: "delivered" })).status).toBe(409);
  });
});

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
