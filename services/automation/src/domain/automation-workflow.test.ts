import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { AutomationWorkflow } from "./automation-workflow";
import { AutomationAction, AutomationTrigger } from "./value-objects/trigger-action";

const AT = new Date("2026-07-13T00:00:00.000Z");

function trigger(): AutomationTrigger {
  const t = AutomationTrigger.create("event", { eventType: "orders.order.paid" });
  if (!t.ok) throw new Error("fixture");
  return t.value;
}

function action(target = "notifications.notification.create"): AutomationAction {
  const a = AutomationAction.create("emit_event", target);
  if (!a.ok) throw new Error("fixture");
  return a.value;
}

function workflow(maxAttempts = 3): AutomationWorkflow {
  const w = AutomationWorkflow.create(UniqueEntityId.from("w1"), { key: "notify-on-paid", trigger: trigger(), actions: [action()], maxAttempts }, "e0", AT);
  w.pullDomainEvents();
  w.activate("e1", AT);
  w.pullDomainEvents();
  return w;
}

describe("AutomationWorkflow", () => {
  it("is created draft and needs at least one action", () => {
    const w = AutomationWorkflow.create(UniqueEntityId.from("w"), { key: "k", trigger: trigger(), actions: [action()] }, "e0", AT);
    expect(w.status.value).toBe("draft");
    expect(() => AutomationWorkflow.create(UniqueEntityId.from("x"), { key: "k", trigger: trigger(), actions: [] }, "e", AT)).toThrow(BusinessRuleError);
  });

  it("executes idempotently by trigger id (replay-safe)", () => {
    const w = workflow();
    expect(w.beginExecution("trig-1", "e2", AT)).toBe(true);
    expect(w.beginExecution("trig-1", "e3", AT)).toBe(false); // replay
    w.completeExecution("trig-1", true, "ok", "e4", AT);
    expect(w.executionFor("trig-1")?.status).toBe("succeeded");
    expect(w.executions).toHaveLength(1);
  });

  it("retries on failure then dead-letters when the budget is exhausted", () => {
    const w = workflow(2);
    w.beginExecution("trig-2", "e2", AT); // attempt 1
    w.completeExecution("trig-2", false, "boom", "e3", AT); // fail → 1 < 2 → retrying
    expect(w.executionFor("trig-2")?.status).toBe("retrying");
    w.retryExecution("trig-2", "e4", AT); // attempt 2 → running
    w.completeExecution("trig-2", false, "boom", "e5", AT); // fail → 2 >= 2 → dead_letter
    expect(w.executionFor("trig-2")?.status).toBe("dead_letter");
    expect(w.executionFor("trig-2")?.attempts).toBe(2);
  });

  it("only executes an active workflow", () => {
    const w = AutomationWorkflow.create(UniqueEntityId.from("w2"), { key: "k2", trigger: trigger(), actions: [action()] }, "e0", AT);
    expect(() => w.beginExecution("t", "e1", AT)).toThrow(BusinessRuleError); // draft
  });
});
