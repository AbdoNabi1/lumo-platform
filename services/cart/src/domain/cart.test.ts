import { describe, expect, it } from "vitest";
import { BusinessRuleError, Money, ProductRef, UniqueEntityId } from "@platform/domain";
import { Cart } from "./cart";
import { Quantity } from "./value-objects/quantity";

function ref(value: string): ProductRef {
  const result = ProductRef.create(value);
  if (!result.ok) throw new Error("invalid fixture");
  return result.value;
}

function qty(value: number): Quantity {
  const result = Quantity.create(value);
  if (!result.ok) throw new Error("invalid fixture");
  return result.value;
}

function money(amountMinor: number): Money {
  const result = Money.create(amountMinor, "USD");
  if (!result.ok) throw new Error("invalid fixture");
  return result.value;
}

function cart(): Cart {
  return Cart.create(UniqueEntityId.from("cart-1"), "customer-1", "USD");
}

describe("Cart", () => {
  it("merges quantities for the same product and totals the lines", () => {
    const c = cart();
    c.addItem(UniqueEntityId.from("li-1"), ref("p1"), qty(2), money(1000));
    c.addItem(UniqueEntityId.from("li-2"), ref("p1"), qty(3), money(1000)); // merges
    c.addItem(UniqueEntityId.from("li-3"), ref("p2"), qty(1), money(500));

    expect(c.items).toHaveLength(2);
    expect(c.totalAmount().amountMinor).toBe(5 * 1000 + 500);
  });

  it("rejects items in a different currency", () => {
    const c = cart();
    const eur = Money.create(1000, "EUR");
    if (!eur.ok) throw new Error("invalid fixture");
    expect(() => c.addItem(UniqueEntityId.from("li-1"), ref("p1"), qty(1), eur.value)).toThrow(
      BusinessRuleError,
    );
  });

  it("checks out a non-empty cart, emitting cart.checked_out", () => {
    const c = cart();
    c.addItem(UniqueEntityId.from("li-1"), ref("p1"), qty(2), money(1000));
    c.checkOut("evt-1", new Date(0));

    expect(c.status).toBe("checked_out");
    const events = c.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]?.eventName).toBe("cart.checked_out");
  });

  it("rejects checking out an empty cart", () => {
    const c = cart();
    expect(() => c.checkOut("evt-1", new Date(0))).toThrow(BusinessRuleError);
  });

  it("rejects modifications after checkout", () => {
    const c = cart();
    c.addItem(UniqueEntityId.from("li-1"), ref("p1"), qty(1), money(1000));
    c.checkOut("evt-1", new Date(0));
    expect(() => c.addItem(UniqueEntityId.from("li-2"), ref("p2"), qty(1), money(500))).toThrow(
      BusinessRuleError,
    );
  });

  it("abandons an active cart, emitting cart.abandoned", () => {
    const c = cart();
    c.addItem(UniqueEntityId.from("li-1"), ref("p1"), qty(1), money(1000));
    c.abandon("evt-1", new Date(0));

    expect(c.status).toBe("abandoned");
    expect(c.pullDomainEvents()[0]?.eventName).toBe("cart.abandoned");
  });
});
