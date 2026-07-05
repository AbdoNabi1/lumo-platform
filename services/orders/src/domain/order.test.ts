import { describe, expect, it } from "vitest";
import { BusinessRuleError, Money, UniqueEntityId } from "@platform/domain";
import { Order } from "./order";
import { OrderItem } from "./order-item";
import { RefundPolicy } from "./refund-policy";
import { AddressSnapshot } from "./value-objects/address-snapshot";
import { OrderNumber } from "./value-objects/order-number";
import { ProductSnapshot } from "./value-objects/product-snapshot";

function line(id: string, amountMinor: number, quantity: number): OrderItem {
  const price = Money.create(amountMinor, "USD");
  if (!price.ok) throw new Error("invalid fixture");
  const snapshot = ProductSnapshot.create(id, `Product ${id}`, price.value);
  if (!snapshot.ok) throw new Error("invalid fixture");
  return OrderItem.create(UniqueEntityId.from(`item-${id}`), snapshot.value, quantity);
}

function address(): AddressSnapshot {
  const result = AddressSnapshot.create("1 Main St", "Town", "12345", "US");
  if (!result.ok) throw new Error("invalid fixture");
  return result.value;
}

function orderNumber(): OrderNumber {
  const result = OrderNumber.create("ORD-1");
  if (!result.ok) throw new Error("invalid fixture");
  return result.value;
}

function placedOrder(): Order {
  return Order.place(
    UniqueEntityId.from("order-1"),
    orderNumber(),
    "customer-1",
    "USD",
    [line("p1", 1000, 2), line("p2", 500, 1)],
    address(),
    "evt-place",
    new Date(0),
  );
}

describe("Order", () => {
  it("places an order, totals the lines, and emits order.placed", () => {
    const order = placedOrder();
    expect(order.status).toBe("placed");
    expect(order.totalAmount().amountMinor).toBe(2500);
    const events = order.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]?.eventName).toBe("order.placed");
  });

  it("rejects placing an order with no items", () => {
    expect(() =>
      Order.place(
        UniqueEntityId.from("order-2"),
        orderNumber(),
        "customer-1",
        "USD",
        [],
        address(),
        "evt",
        new Date(0),
      ),
    ).toThrow(BusinessRuleError);
  });

  it("transitions placed → paid → refunded, emitting events", () => {
    const order = placedOrder();
    order.pullDomainEvents();

    order.markPaid("payment-1", "evt-pay", new Date(0));
    expect(order.status).toBe("paid");
    expect(order.pullDomainEvents()[0]?.eventName).toBe("order.paid");

    order.refund(new RefundPolicy(), "evt-refund", new Date(0));
    expect(order.status).toBe("refunded");
    expect(order.pullDomainEvents()[0]?.eventName).toBe("order.refunded");
  });

  it("rejects refunding an unpaid order (RefundPolicy)", () => {
    const order = placedOrder();
    expect(() => order.refund(new RefundPolicy(), "evt", new Date(0))).toThrow(BusinessRuleError);
  });

  it("rejects paying an order twice", () => {
    const order = placedOrder();
    order.markPaid("payment-1", "evt-pay", new Date(0));
    expect(() => order.markPaid("payment-2", "evt-pay-2", new Date(0))).toThrow(BusinessRuleError);
  });
});
