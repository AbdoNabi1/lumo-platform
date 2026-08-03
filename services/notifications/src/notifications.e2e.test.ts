import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireNotifications } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}

const clock: Clock = { now: () => new Date("2026-07-12T00:00:00.000Z") };

function wire() {
  return wireNotifications({
    serializer: new InMemoryEventSerializer(),
    idGenerator: sequentialIds(),
    clock,
  });
}

const baseInput = {
  idempotencyKey: "orders.order.paid:o-9",
  sourceRef: "orders.order.paid",
  recipient: { recipientRef: "cust-1", destinationRef: "dest-1" },
  channels: ["email"],
  template: {
    templateKey: "order.paid",
    bodyTemplate: "Hi {{name}}",
    subjectTemplate: "Thanks {{name}}",
  },
  variables: { name: "Sam" },
};

async function newNotificationId(
  app: ReturnType<typeof wire>,
  overrides: Record<string, unknown> = {},
): Promise<string> {
  const created = await app.notifications.create({ ...baseInput, ...overrides });
  expect(created.status).toBe(201);
  return (created.body as { notificationId: string }).notificationId;
}

describe("notifications (end to end)", () => {
  it("creates, queues, sends and delivers via a provider callback — with canonical events", async () => {
    const app = wire();
    const id = await newNotificationId(app);

    // Sending before queueing is rejected (must be queued to send) → 409.
    expect((await app.notifications.send({ notificationId: id })).status).toBe(409);

    await app.notifications.queue({ notificationId: id });
    const sent = await app.notifications.send({ notificationId: id });
    expect((sent.body as { status: string }).status).toBe("sent");

    const delivered = await app.notifications.callback({
      notificationId: id,
      provider: "email",
      callbackId: "cb_1",
      kind: "delivered",
    });
    expect((delivered.body as { status: string }).status).toBe("delivered");

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toEqual(
      expect.arrayContaining([
        "notifications.notification.created",
        "notifications.notification.queued",
        "notifications.notification.sent",
        "notifications.notification.delivered",
      ]),
    );
  });

  it("is idempotent on create (same key returns the same notification)", async () => {
    const app = wire();
    const first = await app.notifications.create(baseInput);
    const second = await app.notifications.create(baseInput);
    expect((first.body as { notificationId: string }).notificationId).toBe(
      (second.body as { notificationId: string }).notificationId,
    );
  });

  it("dedupes a replayed provider callback (replay-safe)", async () => {
    const app = wire();
    const id = await newNotificationId(app, { idempotencyKey: "k3" });
    await app.notifications.queue({ notificationId: id });
    await app.notifications.send({ notificationId: id });
    const first = await app.notifications.callback({
      notificationId: id,
      provider: "email",
      callbackId: "cb_9",
      kind: "delivered",
    });
    expect((first.body as { processed: boolean }).processed).toBe(true);
    const replay = await app.notifications.callback({
      notificationId: id,
      provider: "email",
      callbackId: "cb_9",
      kind: "delivered",
    });
    expect((replay.body as { processed: boolean }).processed).toBe(false);
  });

  it("returns 404 for an unknown notification and 422 for empty channels", async () => {
    const app = wire();
    expect((await app.notifications.send({ notificationId: "missing" })).status).toBe(404);
    expect(
      (await app.notifications.create({ ...baseInput, idempotencyKey: "k4", channels: [] })).status,
    ).toBe(422);
  });
});
