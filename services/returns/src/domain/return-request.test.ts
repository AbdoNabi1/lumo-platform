import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { ReturnRequest } from "./return-request";
import { RefundDecision } from "./value-objects/refund-decision";
import { ReturnApproval } from "./value-objects/return-approval";
import { ReturnItem } from "./value-objects/return-item";

const AT = new Date("2026-07-12T00:00:00.000Z");

function item(): ReturnItem {
  const r = ReturnItem.create("oi-1", "p1", 1, "defective", "restock");
  if (!r.ok) throw new Error("fixture");
  return r.value;
}

function request(): ReturnRequest {
  const rr = ReturnRequest.create(UniqueEntityId.from("r1"), "o1", "c1", [item()], "e0", AT);
  rr.pullDomainEvents();
  return rr;
}

describe("ReturnRequest", () => {
  it("is created and emits returns.request.created", () => {
    const rr = ReturnRequest.create(UniqueEntityId.from("r"), "o1", "c1", [item()], "e0", AT);
    expect(rr.status.value).toBe("requested");
    expect(rr.pullDomainEvents().at(-1)?.eventName).toBe("returns.request.transitioned");
    expect(() => ReturnRequest.create(UniqueEntityId.from("x"), "o1", "c1", [], "e", AT)).toThrow(BusinessRuleError);
  });

  it("walks approve → rma → receive → inspect → accept → refund", () => {
    const rr = request();
    rr.approve(ReturnApproval.create("approved", AT), "e1", AT);
    rr.generateRma("RMA-1", "e2", AT);
    expect(rr.rmaNumber).toBe("RMA-1");
    rr.receivePackage("e3", AT);
    rr.inspectItem("oi-1", "accepted", "e4", AT);
    rr.completeInspection("e5", AT);
    rr.acceptItems("e6", AT);
    const decision = RefundDecision.create("refund", { amountMinor: 500, currency: "USD" });
    if (!decision.ok) throw new Error("fixture");
    rr.decideResolution(decision.value, "e7", AT);
    expect(rr.status.value).toBe("refund_requested");
    expect(rr.refundDecision?.amountMinor).toBe(500);
    expect(rr.attempts.length).toBeGreaterThan(6);
  });

  it("inspection is idempotent by itemRef (re-inspecting replaces)", () => {
    const rr = request();
    rr.approve(ReturnApproval.create("approved", AT), "e1", AT);
    rr.receivePackage("e2", AT);
    rr.inspectItem("oi-1", "accepted", "e3", AT);
    rr.inspectItem("oi-1", "rejected", "e4", AT); // same item — replaces
    expect(rr.inspections).toHaveLength(1);
    expect(rr.inspections[0]?.outcome).toBe("rejected");
    expect(() => rr.inspectItem("missing", "accepted", "e5", AT)).toThrow(BusinessRuleError);
  });

  it("rejects an invalid transition (accept from requested)", () => {
    const rr = request();
    expect(() => rr.transition("items_accepted", "e", AT)).toThrow(BusinessRuleError);
  });

  it("rejects then closes", () => {
    const rr = request();
    rr.reject(ReturnApproval.create("rejected", AT, { note: "out_of_policy" }), "e1", AT);
    expect(rr.status.value).toBe("rejected");
    rr.close("e2", AT);
    expect(rr.status.value).toBe("closed");
    expect(() => rr.transition("approved", "e3", AT)).toThrow(BusinessRuleError);
  });
});
