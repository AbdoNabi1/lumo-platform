import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { NotFoundError } from "@platform/utils";
import { wireOrders } from "../composition";

function sequentialIds(): IdGenerator {
  let n = 0;
  return { generate: () => `id-${(n += 1)}` };
}

const clock: Clock = { now: () => new Date("2026-07-26T00:00:00.000Z") };

function wire() {
  return wireOrders({
    serializer: new InMemoryEventSerializer(),
    idGenerator: sequentialIds(),
    clock,
  });
}

describe("GetOrder (read surface for other contexts' consumers)", () => {
  it("resolves customerRef/orderNumber/currency for an existing order", async () => {
    const app = wire();
    const placed = await app.orders.place({
      customerRef: "customer-1",
      currency: "USD",
      items: [{ productId: "p-1", name: "Toy Wagon", unitPriceAmountMinor: 1999, quantity: 2 }],
      shippingAddress: { line1: "1 Main St", city: "Town", postalCode: "12345", country: "US" },
    });
    const orderId = (placed.body as { orderId: string }).orderId;

    const result = await app.activities.markOrderPaid.execute({ orderId, paymentRef: "payment-1" });
    expect(result.ok).toBe(true);

    const fetched = await app.queries.getOrder.execute({ orderId });
    expect(fetched.ok).toBe(true);
    if (!fetched.ok) throw new Error("unreachable");
    expect(fetched.value.customerRef).toBe("customer-1");
    expect(fetched.value.currency).toBe("USD");
    expect(fetched.value.status).toBe("paid");
  });

  it("returns NotFound for an unknown order", async () => {
    const app = wire();
    const result = await app.queries.getOrder.execute({ orderId: "missing" });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("unreachable");
    expect(result.error).toBeInstanceOf(NotFoundError);
  });
});
