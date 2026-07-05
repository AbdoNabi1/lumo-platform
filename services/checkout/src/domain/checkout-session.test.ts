import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { CheckoutSession } from "./checkout-session";

function session(): CheckoutSession {
  return CheckoutSession.start(UniqueEntityId.from("cs-1"), "cart-1", "customer-1");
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
});
