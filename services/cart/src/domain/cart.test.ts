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

const id = (v: string): UniqueEntityId => UniqueEntityId.from(v);
const NOW = new Date("2026-07-12T00:00:00.000Z");

function cart(): Cart {
  return Cart.create(id("cart-1"), { customerRef: "customer-1", currency: "USD" });
}

describe("Cart", () => {
  it("supports guest carts (session-bound) and customer carts", () => {
    const guest = Cart.create(id("g"), { sessionRef: "sess-1", currency: "USD" });
    expect(guest.isGuest).toBe(true);
    expect(cart().isGuest).toBe(false);
    expect(() => Cart.create(id("x"), { currency: "USD" })).toThrow(BusinessRuleError); // no owner
  });

  it("merges quantities for the same product and totals the lines (snapshot subtotal)", () => {
    const c = cart();
    c.addItem(id("li-1"), ref("p1"), qty(2), { unitPrice: money(1000), inventorySnapshot: 9 });
    c.addItem(id("li-2"), ref("p1"), qty(3), { unitPrice: money(1000) }); // merges
    c.addItem(id("li-3"), ref("p2"), qty(1), { unitPrice: money(500) });

    expect(c.items).toHaveLength(2);
    expect(c.items[0]?.inventorySnapshot).toBe(9);
    expect(c.totalAmount().amountMinor).toBe(5 * 1000 + 500);
  });

  it("rejects items in a different currency", () => {
    const c = cart();
    const eur = Money.create(1000, "EUR");
    if (!eur.ok) throw new Error("invalid fixture");
    expect(() => c.addItem(id("li-1"), ref("p1"), qty(1), { unitPrice: eur.value })).toThrow(
      BusinessRuleError,
    );
  });

  it("replaces a variant and clears the cart", () => {
    const c = cart();
    c.addItem(id("li-1"), ref("p1"), qty(2), { unitPrice: money(1000) });
    c.replaceItemVariant("p1", ref("p1-red"), qty(1), { unitPrice: money(1200) }, id("li-2"));
    expect(c.items).toHaveLength(1);
    expect(c.items[0]?.productRef.value).toBe("p1-red");
    c.clear();
    expect(c.items).toHaveLength(0);
  });

  it("locks (frozen), unlocks, saves, restores, and expires", () => {
    const c = cart();
    c.addItem(id("li-1"), ref("p1"), qty(1), { unitPrice: money(1000) });

    c.lock("e1", NOW);
    expect(c.status).toBe("locked");
    expect(() => c.addItem(id("li-2"), ref("p2"), qty(1), { unitPrice: money(1) })).toThrow(
      BusinessRuleError,
    );
    c.unlock();
    expect(c.status).toBe("active");

    c.saveForLater("e2", NOW);
    expect(c.status).toBe("saved");
    c.restore();
    expect(c.status).toBe("active");

    c.expire("e3", NOW);
    expect(c.status).toBe("expired");
    expect(c.pullDomainEvents().map((e) => e.eventName)).toEqual([
      "cart.locked",
      "cart.saved",
      "cart.expired",
    ]);
  });

  it("merges a guest cart into a customer cart (guest → customer), emitting cart.merged", () => {
    const customer = cart();
    customer.addItem(id("c1"), ref("p1"), qty(1), { unitPrice: money(1000) });
    const guest = Cart.create(id("guest"), { sessionRef: "sess-1", currency: "USD" });
    guest.addItem(id("g1"), ref("p1"), qty(2), { unitPrice: money(1000) }); // same product accumulates
    guest.addItem(id("g2"), ref("p2"), qty(1), { unitPrice: money(500) });

    customer.merge(guest, "e1", NOW);
    expect(customer.items).toHaveLength(2);
    expect(customer.items[0]?.quantity.value).toBe(3);
    expect(customer.pullDomainEvents().at(-1)?.eventName).toBe("cart.merged");
  });

  it("checks out a non-empty cart, emitting cart.checked_out; rejects empty + post-checkout edits", () => {
    const c = cart();
    c.addItem(id("li-1"), ref("p1"), qty(2), { unitPrice: money(1000) });
    c.checkOut("evt-1", NOW);
    expect(c.status).toBe("checked_out");
    expect(c.pullDomainEvents()[0]?.eventName).toBe("cart.checked_out");
    expect(() => c.addItem(id("li-2"), ref("p2"), qty(1), { unitPrice: money(500) })).toThrow(
      BusinessRuleError,
    );
    expect(() => cart().checkOut("e", NOW)).toThrow(BusinessRuleError); // empty
  });

  it("abandons an active cart, emitting cart.abandoned", () => {
    const c = cart();
    c.addItem(id("li-1"), ref("p1"), qty(1), { unitPrice: money(1000) });
    c.abandon("evt-1", NOW);
    expect(c.status).toBe("abandoned");
    expect(c.pullDomainEvents()[0]?.eventName).toBe("cart.abandoned");
  });
});
