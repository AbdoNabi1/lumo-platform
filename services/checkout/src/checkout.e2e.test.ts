import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireCheckout } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}

const clock: Clock = { now: () => new Date("2026-06-30T00:00:00.000Z") };

function wire() {
  return wireCheckout({
    serializer: new InMemoryEventSerializer(),
    idGenerator: sequentialIds(),
    clock,
  });
}

async function newSessionId(app: ReturnType<typeof wire>): Promise<string> {
  const started = await app.checkout.start({
    cartRef: "cart-1",
    customerRef: "customer-1",
    currency: "USD",
    items: [{ productRef: "p1", quantity: 2, unitPriceMinor: 1000 }],
  });
  expect(started.status).toBe(201);
  return (started.body as { checkoutSessionId: string }).checkoutSessionId;
}

const usAddress = { name: "Ada", line1: "1 St", city: "Town", postalCode: "12345", country: "US" };

describe("checkout (end to end)", () => {
  it("starts then completes a session, publishing checkout.completed", async () => {
    const app = wire();
    const id = await newSessionId(app);

    const completed = await app.checkout.complete({ checkoutSessionId: id, orderRef: "order-1" });
    expect(completed.status).toBe(200);
    expect((completed.body as { state: string }).state).toBe("completed");

    expect(await app.drainOutbox()).toBe(1);
    expect(app.deliveredEventTypes).toContain("checkout.checkout_session.completed");
  });

  it("fails a session, publishing checkout.failed", async () => {
    const app = wire();
    const id = await newSessionId(app);

    const failed = await app.checkout.fail({ checkoutSessionId: id, reason: "payment_failed" });
    expect(failed.status).toBe(200);
    expect((failed.body as { state: string }).state).toBe("failed");

    expect(await app.drainOutbox()).toBe(1);
    expect(app.deliveredEventTypes).toContain("checkout.checkout_session.failed");
  });

  it("rejects completing an already-failed session (409)", async () => {
    const app = wire();
    const id = await newSessionId(app);
    await app.checkout.fail({ checkoutSessionId: id, reason: "payment_failed" });
    const response = await app.checkout.complete({ checkoutSessionId: id, orderRef: "order-1" });
    expect(response.status).toBe(409);
  });

  it("returns 404 for an unknown session", async () => {
    const app = wire();
    const response = await app.checkout.complete({
      checkoutSessionId: "missing",
      orderRef: "order-1",
    });
    expect(response.status).toBe(404);
  });

  it("rejects starting checkout with a blank cart reference (422)", async () => {
    const app = wire();
    const response = await app.checkout.start({
      cartRef: "  ",
      customerRef: "customer-1",
      currency: "USD",
    });
    expect(response.status).toBe(422);
  });

  it("orchestrates the full flow: addresses → tax → shipping → recalc → draft + payment-intent", async () => {
    const app = wire();
    const id = await newSessionId(app); // 1 line, 2 × 1000 = 2000 subtotal

    expect(
      (await app.checkout.setBilling({ checkoutSessionId: id, address: usAddress })).status,
    ).toBe(200);
    expect(
      (await app.checkout.setShipping({ checkoutSessionId: id, address: usAddress })).status,
    ).toBe(200);

    // Validate pricing + inventory (via port stubs).
    const validation = await app.checkout.validate({ checkoutSessionId: id });
    expect((validation.body as { valid: boolean }).valid).toBe(true);

    // Request tax (stub Finance → 10% = 200) and select a shipping option (stub Shipping → 500).
    expect((await app.checkout.requestTax({ checkoutSessionId: id })).status).toBe(200);
    const quote = await app.checkout.requestShipping({ checkoutSessionId: id });
    expect((quote.body as { options: unknown[] }).options.length).toBeGreaterThan(0);
    await app.checkout.selectShippingMethod({
      checkoutSessionId: id,
      method: "standard",
      amountMinor: 500,
    });
    await app.checkout.selectPaymentMethod({ checkoutSessionId: id, method: "card" });

    const recalculated = await app.checkout.recalculate({ checkoutSessionId: id });
    expect((recalculated.body as { grandTotalMinor: number }).grandTotalMinor).toBe(
      2000 + 200 + 500,
    );

    const draft = await app.checkout.orderDraft({ checkoutSessionId: id });
    expect(draft.status).toBe(200);
    const intent = await app.checkout.paymentIntentRequest({ checkoutSessionId: id });
    expect((intent.body as { amountMinor: number }).amountMinor).toBe(2700);

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toContain("checkout.checkout_session.recalculated");
  });
});
