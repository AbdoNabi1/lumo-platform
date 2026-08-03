import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { wireAutomation } from "./composition";

function sequentialIds(): IdGenerator {
  let counter = 0;
  return { generate: () => `id-${(counter += 1)}` };
}
const clock: Clock = { now: () => new Date("2026-07-13T00:00:00.000Z") };
function wire() {
  return wireAutomation({ serializer: new InMemoryEventSerializer(), idGenerator: sequentialIds(), clock });
}

const createInput = {
  key: "notify-on-paid",
  trigger: { kind: "event" as const, eventType: "orders.order.paid" },
  actions: [{ kind: "emit_event" as const, target: "notifications.notification.create" }],
};

describe("automation (end to end)", () => {
  it("creates, activates, runs a workflow (dispatches actions) — with canonical events", async () => {
    const app = wire();
    const created = await app.automation.create(createInput);
    expect(created.status).toBe(201);
    await app.automation.advance({ key: "notify-on-paid", to: "active" });

    const run = await app.automation.run({ key: "notify-on-paid", triggerId: "evt-1" });
    expect((run.body as { executed: boolean; executionStatus: string }).executed).toBe(true);
    expect((run.body as { executionStatus: string }).executionStatus).toBe("succeeded");
    expect(app.dispatcher.dispatched).toHaveLength(1);

    // Replayed trigger — no-op (idempotent).
    const replay = await app.automation.run({ key: "notify-on-paid", triggerId: "evt-1" });
    expect((replay.body as { executed: boolean }).executed).toBe(false);
    expect(app.dispatcher.dispatched).toHaveLength(1);

    await app.drainOutbox();
    expect(app.deliveredEventTypes).toEqual(
      expect.arrayContaining(["automation.workflow.created", "automation.workflow.activated", "automation.execution.started", "automation.execution.succeeded"]),
    );
  });

  it("dead-letters after exhausting retries when the action fails", async () => {
    const app = wire();
    await app.automation.create({ ...createInput, key: "flaky", maxAttempts: 1, actions: [{ kind: "call_port", target: "will-fail" }] });
    app.dispatcher.failTarget("will-fail");
    await app.automation.advance({ key: "flaky", to: "active" });
    const run = await app.automation.run({ key: "flaky", triggerId: "t1" });
    expect((run.body as { executionStatus: string }).executionStatus).toBe("dead_letter");
    await app.drainOutbox();
    expect(app.deliveredEventTypes).toContain("automation.execution.dead_letter");
  });

  it("creates idempotently and 404s running an unknown workflow", async () => {
    const app = wire();
    const first = await app.automation.create(createInput);
    const second = await app.automation.create(createInput);
    expect((first.body as { workflowId: string }).workflowId).toBe((second.body as { workflowId: string }).workflowId);
    expect((await app.automation.run({ key: "missing", triggerId: "t" })).status).toBe(404);
  });
});
