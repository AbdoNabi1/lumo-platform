import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wirePayments } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}

const clock: Clock = { now: () => new Date("2026-06-30T00:00:00.000Z") };

function wire() {
  return wirePayments({
    serializer: new InMemoryEventSerializer(),
    idGenerator: sequentialIds(),
    clock,
  });
}

async function newIntentId(app: ReturnType<typeof wire>): Promise<string> {
  const created = await app.payments.createIntent({
    orderRef: "order-1",
    amountMinor: 3500,
    currency: "USD",
  });
  expect(created.status).toBe(201);
  return (created.body as { paymentIntentId: string }).paymentIntentId;
}

describe("payments (end to end)", () => {
  it("creates, captures, and refunds an intent, publishing the events", async () => {
    const app = wire();
    const id = await newIntentId(app);

    const captured = await app.payments.capture({ paymentIntentId: id, pspToken: "tok_123" });
    expect(captured.status).toBe(200);
    expect((captured.body as { status: string }).status).toBe("captured");

    const refunded = await app.payments.refund({
      paymentIntentId: id,
      amountMinor: 3500,
      currency: "USD",
    });
    expect(refunded.status).toBe(200);
    expect((refunded.body as { status: string }).status).toBe("refunded");

    expect(await app.drainOutbox()).toBe(2);
    expect(app.deliveredEventTypes).toEqual([
      "payments.payment_intent.captured",
      "payments.payment_intent.refunded",
    ]);
  });

  it("fails a payment intent (200) and publishes payment.failed", async () => {
    const app = wire();
    const id = await newIntentId(app);
    const failed = await app.payments.fail({ paymentIntentId: id, reason: "card_declined" });
    expect(failed.status).toBe(200);
    expect((failed.body as { status: string }).status).toBe("failed");
    expect(await app.drainOutbox()).toBe(1);
    expect(app.deliveredEventTypes).toContain("payments.payment_intent.failed");
  });

  it("rejects a refund greater than captured (409)", async () => {
    const app = wire();
    const id = await newIntentId(app);
    await app.payments.capture({ paymentIntentId: id, pspToken: "tok_123" });
    const response = await app.payments.refund({
      paymentIntentId: id,
      amountMinor: 9999,
      currency: "USD",
    });
    expect(response.status).toBe(409);
  });

  it("returns 404 for an unknown intent", async () => {
    const app = wire();
    const response = await app.payments.capture({ paymentIntentId: "missing", pspToken: "tok_1" });
    expect(response.status).toBe(404);
  });

  it("rejects an invalid amount at creation (422)", async () => {
    const app = wire();
    const response = await app.payments.createIntent({
      orderRef: "order-1",
      amountMinor: -1,
      currency: "USD",
    });
    expect(response.status).toBe(422);
  });

  it("runs the full Sprint 4.8 lifecycle: create -> authorize -> capture -> refund, with an illegal-transition 409", async () => {
    const app = wire();

    const created = await app.payments.createIntentLifecycle({
      orderRef: "order-2",
      amountMinor: 5000,
      currency: "USD",
    });
    expect(created.status).toBe(201);
    const id = (created.body as { paymentIntentId: string }).paymentIntentId;
    expect((created.body as { status: string }).status).toBe("created");

    expect(
      (await app.payments.advance({ paymentIntentId: id, toStatus: "processing" })).status,
    ).toBe(200);

    const authorized = await app.payments.authorize({
      paymentIntentId: id,
      pspReference: "psp-ref-1",
      paymentMethodToken: "tok_abc",
      paymentMethodBrand: "visa",
      authorizedAmountMinor: 5000,
    });
    expect(authorized.status).toBe(200);
    expect((authorized.body as { status: string }).status).toBe("authorized");

    const captured = await app.payments.captureLifecycle({ paymentIntentId: id });
    expect(captured.status).toBe(200);
    expect((captured.body as { status: string }).status).toBe("captured");

    const refunded = await app.payments.refundLifecycle({
      paymentIntentId: id,
      amountMinor: 5000,
      currency: "USD",
    });
    expect(refunded.status).toBe(200);
    expect((refunded.body as { status: string }).status).toBe("refunded");

    // Illegal: refunded has no outgoing transitions.
    const illegal = await app.payments.advance({ paymentIntentId: id, toStatus: "processing" });
    expect(illegal.status).toBe(409);
  });

  it("webhook idempotency: first processed, replay deduped", async () => {
    const app = wire();
    const created = await app.payments.createIntentLifecycle({
      orderRef: "order-3",
      amountMinor: 1000,
      currency: "USD",
    });
    const id = (created.body as { paymentIntentId: string }).paymentIntentId;
    await app.payments.advance({ paymentIntentId: id, toStatus: "processing" });

    const first = await app.payments.recordWebhook({
      paymentIntentId: id,
      provider: "stripe",
      eventId: "evt-webhook-1",
      kind: "authorized",
    });
    expect(first.status).toBe(200);
    expect((first.body as { duplicate: boolean }).duplicate).toBe(false);
    expect((first.body as { status: string }).status).toBe("authorized");

    const replay = await app.payments.recordWebhook({
      paymentIntentId: id,
      provider: "stripe",
      eventId: "evt-webhook-1",
      kind: "authorized",
    });
    expect(replay.status).toBe(200);
    expect((replay.body as { duplicate: boolean }).duplicate).toBe(true);
  });

  it("returns a single payment intent by id", async () => {
    const app = wire();
    const id = await newIntentId(app);
    const response = await app.payments.getPaymentIntent({ paymentIntentId: id });
    expect(response.status).toBe(200);
  });
});
