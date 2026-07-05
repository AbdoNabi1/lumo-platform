import { describe, expect, it } from "vitest";
import { BusinessRuleError, Money, UniqueEntityId } from "@platform/domain";
import { PaymentIntent } from "./payment-intent";
import { PspToken } from "./value-objects/psp-token";

function usd(amountMinor: number): Money {
  const result = Money.create(amountMinor, "USD");
  if (!result.ok) throw new Error("invalid fixture");
  return result.value;
}

function token(): PspToken {
  const result = PspToken.create("tok_123");
  if (!result.ok) throw new Error("invalid fixture");
  return result.value;
}

function intent(): PaymentIntent {
  return PaymentIntent.create(UniqueEntityId.from("pi-1"), "order-1", usd(3500));
}

describe("PaymentIntent", () => {
  it("captures and emits payment.captured", () => {
    const pi = intent();
    pi.capture(token(), "evt-1", new Date(0));
    expect(pi.status.value).toBe("captured");
    const events = pi.pullDomainEvents();
    expect(events).toHaveLength(1);
    expect(events[0]?.eventName).toBe("payment.captured");
  });

  it("fails from requires_payment and emits payment.failed", () => {
    const pi = intent();
    pi.fail("card_declined", "evt-1", new Date(0));
    expect(pi.status.value).toBe("failed");
    expect(pi.pullDomainEvents()[0]?.eventName).toBe("payment.failed");
  });

  it("rejects capturing a failed payment", () => {
    const pi = intent();
    pi.fail("card_declined", "evt-1", new Date(0));
    expect(() => pi.capture(token(), "evt-2", new Date(0))).toThrow(BusinessRuleError);
  });

  it("refunds up to the captured amount, then marks refunded", () => {
    const pi = intent();
    pi.capture(token(), "evt-1", new Date(0));
    pi.pullDomainEvents();

    pi.refund(usd(1500), "evt-2", new Date(0));
    expect(pi.status.value).toBe("captured"); // partial
    expect(pi.pullDomainEvents()[0]?.eventName).toBe("payment.refunded");

    pi.refund(usd(2000), "evt-3", new Date(0));
    expect(pi.status.value).toBe("refunded"); // fully refunded
  });

  it("rejects refunding more than captured", () => {
    const pi = intent();
    pi.capture(token(), "evt-1", new Date(0));
    expect(() => pi.refund(usd(4000), "evt-2", new Date(0))).toThrow(BusinessRuleError);
  });

  it("rejects refunding before capture", () => {
    const pi = intent();
    expect(() => pi.refund(usd(100), "evt-1", new Date(0))).toThrow(BusinessRuleError);
  });
});
