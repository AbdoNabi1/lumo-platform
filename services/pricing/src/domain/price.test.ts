import { describe, expect, it } from "vitest";
import { BusinessRuleError, Money, ProductRef, UniqueEntityId } from "@platform/domain";
import { Price } from "./price";
import { PriceList } from "./price-list";
import { Currency } from "./value-objects/currency";

function usd(amount: number): Money {
  const money = Money.create(amount, "USD");
  if (!money.ok) throw new Error("invalid fixture");
  return money.value;
}

function productRef(): ProductRef {
  const ref = ProductRef.create("product-1");
  if (!ref.ok) throw new Error("invalid fixture");
  return ref.value;
}

function must<T>(r: { ok: boolean; value?: T }): T {
  if (!r.ok || r.value === undefined) throw new Error("invalid fixture");
  return r.value;
}

const AT = new Date("2026-06-30T00:00:00.000Z");

function priceFixture(): Price {
  return must(
    Price.create(UniqueEntityId.from("price-1"), "list-1", productRef(), { amount: usd(1999) }),
  );
}

describe("Price", () => {
  it("creates a draft with base + optional compare-at/cost (same currency)", () => {
    const price = must(
      Price.create(UniqueEntityId.from("p"), "list-1", productRef(), {
        amount: usd(1999),
        compareAt: usd(2499),
        cost: usd(800),
      }),
    );
    expect(price.status).toBe("draft");
    expect(price.amount.amountMinor).toBe(1999);
    expect(price.compareAt?.amountMinor).toBe(2499);
    expect(price.cost?.amountMinor).toBe(800);
  });

  it("rejects a compare-at in a different currency (422)", () => {
    const eur = Money.create(2499, "EUR");
    if (!eur.ok) throw new Error("fixture");
    const r = Price.create(UniqueEntityId.from("p"), "list-1", productRef(), {
      amount: usd(1999),
      compareAt: eur.value,
    });
    expect(r.ok).toBe(false);
  });

  it("rejects an inverted effective window (422)", () => {
    const r = Price.create(UniqueEntityId.from("p"), "list-1", productRef(), {
      amount: usd(1999),
      effectiveFrom: new Date("2026-07-10T00:00:00.000Z"),
      effectiveTo: new Date("2026-07-01T00:00:00.000Z"),
    });
    expect(r.ok).toBe(false);
  });

  it("emits price.changed when the amount changes", () => {
    const price = priceFixture();
    expect(price.change(usd(1799), { compareAt: usd(1999) }, "evt-1", AT).ok).toBe(true);
    expect(price.amount.amountMinor).toBe(1799);
    expect(price.compareAt?.amountMinor).toBe(1999);
    const events = price.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]?.eventName).toBe("price.changed");
  });

  it("publishes once and reports a future window as scheduled", () => {
    const price = priceFixture();
    expect(price.setEffectiveWindow(new Date("2026-07-10T00:00:00.000Z")).ok).toBe(true);
    expect(price.publish("evt-p", AT).ok).toBe(true);
    expect(price.status).toBe("published");
    expect(price.isScheduled(AT)).toBe(true);
    expect(price.pullDomainEvents().at(-1)?.eventName).toBe("price.published");
    expect(price.publish("evt-p2", AT).ok).toBe(false); // already published
  });
});

describe("PriceList", () => {
  it("activates a draft and rejects double activation", () => {
    const currency = Currency.create("USD");
    if (!currency.ok) throw new Error("invalid fixture");
    const list = PriceList.create(UniqueEntityId.from("list-1"), "Retail", currency.value);

    expect(list.status).toBe("draft");
    list.activate();
    expect(list.status).toBe("active");
    expect(() => list.activate()).toThrow(BusinessRuleError);
  });
});
