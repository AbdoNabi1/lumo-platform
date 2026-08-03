import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { CheckoutSession } from "./checkout-session";
import { CheckoutItem } from "./value-objects/checkout-item";
import { CheckoutAddress } from "./value-objects/checkout-address";
import { PaymentSelection, ShippingSelection } from "./value-objects/selections";

function item(): CheckoutItem {
  const r = CheckoutItem.create({ productRef: "p1", quantity: 2, unitPriceMinor: 1000 });
  if (!r.ok) throw new Error("fixture");
  return r.value;
}

function address(): CheckoutAddress {
  const r = CheckoutAddress.create({
    name: "Ada",
    line1: "1 St",
    city: "Town",
    postalCode: "12345",
    country: "US",
  });
  if (!r.ok) throw new Error("fixture");
  return r.value;
}

function session(): CheckoutSession {
  return CheckoutSession.start(
    UniqueEntityId.from("cs-1"),
    { cartRef: "cart-1", customerRef: "customer-1", currency: "USD" },
    [item()],
  );
}

describe("CheckoutSession", () => {
  it("starts in the started state with no events", () => {
    const cs = session();
    expect(cs.state.value).toBe("started");
    expect(cs.orderRef).toBeNull();
    expect(cs.pullDomainEvents()).toHaveLength(0);
  });

  it("completes, recording the order and emitting checkout.completed", () => {
    const cs = session();
    cs.complete("order-1", "evt-1", new Date(0));
    expect(cs.state.value).toBe("completed");
    expect(cs.orderRef).toBe("order-1");
    const events = cs.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]?.eventName).toBe("checkout.completed");
  });

  it("fails, emitting checkout.failed", () => {
    const cs = session();
    cs.fail("payment_failed", "evt-1", new Date(0));
    expect(cs.state.value).toBe("failed");
    expect(cs.pullDomainEvents()[0]?.eventName).toBe("checkout.failed");
  });

  it("rejects completing a session that is not started", () => {
    const cs = session();
    cs.fail("payment_failed", "evt-1", new Date(0));
    expect(() => cs.complete("order-1", "evt-2", new Date(0))).toThrow(BusinessRuleError);
  });

  it("supports guest checkout (session-bound) and requires an owner", () => {
    const guest = CheckoutSession.start(UniqueEntityId.from("g"), {
      cartRef: "c",
      sessionRef: "sess-1",
      currency: "USD",
    });
    expect(guest.customerRef).toBeNull();
    expect(() =>
      CheckoutSession.start(UniqueEntityId.from("x"), { cartRef: "c", currency: "USD" }),
    ).toThrow(BusinessRuleError);
  });

  it("assembles totals from snapshots (sum only) and emits checkout.recalculated", () => {
    const cs = session(); // 1 line, 2 × 1000 = 2000 subtotal
    cs.applyTaxSnapshot(200);
    const shipping = ShippingSelection.create("standard", 500);
    if (!shipping.ok) throw new Error("fixture");
    cs.selectShipping(shipping.value);
    cs.applyPromotionSnapshot(300);
    cs.recalculateTotals("e1", new Date(0));

    expect(cs.totals?.subtotalMinor).toBe(2000);
    expect(cs.totals?.grandTotalMinor).toBe(2000 + 200 + 500 - 300);
    expect(cs.pullDomainEvents().at(-1)?.eventName).toBe("checkout.recalculated");
  });

  it("assembles an order draft + payment-intent request once ready; guards prerequisites", () => {
    const cs = session();
    expect(() => cs.generateOrderDraft()).toThrow(BusinessRuleError); // no addresses/totals yet

    cs.setBillingAddress(address());
    cs.setShippingAddress(address());
    cs.applyTaxSnapshot(0);
    cs.recalculateTotals("e1", new Date(0));
    const payment = PaymentSelection.create("card");
    if (!payment.ok) throw new Error("fixture");
    cs.selectPayment(payment.value);
    cs.pullDomainEvents();

    const draft = cs.generateOrderDraft();
    expect(draft.items).toHaveLength(1);
    expect(draft.totals.grandTotalMinor).toBe(2000);
    const intent = cs.generatePaymentIntentRequest();
    expect(intent.amountMinor).toBe(2000);
    expect(intent.paymentMethod).toBe("card");
  });

  it("locks (requires totals) and expires", () => {
    const cs = session();
    expect(() => cs.lock("e1", new Date(0))).toThrow(BusinessRuleError); // no totals
    cs.applyTaxSnapshot(0);
    cs.recalculateTotals("e1", new Date(0));
    cs.lock("e2", new Date(0));
    expect(cs.state.value).toBe("locked");
    // A locked session can still complete (payment done) but not be edited.
    expect(() => cs.setBillingAddress(address())).toThrow(BusinessRuleError);
    cs.complete("order-9", "e3", new Date(0));
    expect(cs.state.value).toBe("completed");
    expect(() => cs.expire("e4", new Date(0))).toThrow(BusinessRuleError); // completed cannot expire
  });
});
