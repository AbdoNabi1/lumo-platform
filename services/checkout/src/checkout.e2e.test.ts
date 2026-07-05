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
  const started = await app.checkout.start({ cartRef: "cart-1", customerRef: "customer-1" });
  expect(started.status).toBe(201);
  return (started.body as { checkoutSessionId: string }).checkoutSessionId;
}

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
    const response = await app.checkout.start({ cartRef: "  ", customerRef: "customer-1" });
    expect(response.status).toBe(422);
  });
});
