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

describe("payments lifecycle (end to end)", () => {
  it("runs the explicit lifecycle: create → authorize → capture → refund, with canonical events", async () => {
    const app = wire();
    const created = await app.payments.create({
      orderRef: "order-9",
      amountMinor: 3500,
      currency: "USD",
      paymentMethod: { type: "card", token: "pm_1" },
    });
    expect(created.status).toBe(201);
    const id = (created.body as { paymentIntentId: string }).paymentIntentId;

    // Illegal jump (created → captured) is rejected by the transition table (409).
    expect((await app.payments.advance({ paymentIntentId: id, to: "captured" })).status).toBe(409);

    expect((await app.payments.advance({ paymentIntentId: id, to: "authorized" })).status).toBe(
      200,
    );
    const captured = await app.payments.captureIntent({ paymentIntentId: id, pspToken: "tok_1" });
    expect((captured.body as { status: string }).status).toBe("captured");
    const refunded = await app.payments.refundIntent({ paymentIntentId: id, amountMinor: 3500 });
    expect((refunded.body as { status: string }).status).toBe("refunded");

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toEqual(
      expect.arrayContaining([
        "payments.intent.created",
        "payments.intent.authorized",
        "payments.intent.captured",
        "payments.refund.requested",
        "payments.refund.completed",
      ]),
    );
  });

  it("processes a webhook once and dedupes replays (idempotent, replay-safe)", async () => {
    const app = wire();
    const created = await app.payments.create({
      orderRef: "order-w",
      amountMinor: 1000,
      currency: "USD",
    });
    const id = (created.body as { paymentIntentId: string }).paymentIntentId;

    const first = await app.payments.webhook({
      paymentIntentId: id,
      provider: "stub",
      webhookEventId: "evt_1",
      kind: "authorized",
    });
    expect((first.body as { processed: boolean; status: string }).processed).toBe(true);
    expect((first.body as { status: string }).status).toBe("authorized"); // webhook mapped to a validated transition

    const replay = await app.payments.webhook({
      paymentIntentId: id,
      provider: "stub",
      webhookEventId: "evt_1",
      kind: "authorized",
    });
    expect((replay.body as { processed: boolean }).processed).toBe(false); // duplicate deduped

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toContain("payments.webhook.received");
  });
});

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
});
