import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { Experiment } from "./experiment";
import { ExperimentAudience, Variant } from "./value-objects/variant";

const AT = new Date("2026-07-13T00:00:00.000Z");

function variant(key: string, allocation: number, isControl: boolean): Variant {
  const v = Variant.create(key, allocation, isControl);
  if (!v.ok) throw new Error("fixture");
  return v.value;
}

function audience(): ExperimentAudience {
  const a = ExperimentAudience.create([], 100);
  if (!a.ok) throw new Error("fixture");
  return a.value;
}

function experiment(): Experiment {
  const e = Experiment.create(UniqueEntityId.from("x1"), { key: "cta-color", type: "ab", variants: [variant("control", 50, true), variant("treatment", 50, false)], audience: audience(), goalRef: "conversion_rate" }, "e0", AT);
  e.pullDomainEvents();
  return e;
}

describe("Experiment", () => {
  it("validates variant allocations sum to 100 and exactly one control", () => {
    expect(experiment().status.value).toBe("draft");
    expect(() => Experiment.create(UniqueEntityId.from("x"), { key: "k", type: "ab", variants: [variant("a", 40, true), variant("b", 40, false)], audience: audience(), goalRef: "g" }, "e", AT)).toThrow(BusinessRuleError); // sums to 80
    expect(() => Experiment.create(UniqueEntityId.from("y"), { key: "k", type: "ab", variants: [variant("a", 50, true), variant("b", 50, true)], audience: audience(), goalRef: "g" }, "e", AT)).toThrow(BusinessRuleError); // two controls
  });

  it("records results (idempotent by variant) and detects the winner on complete", () => {
    const e = experiment();
    e.start("e1", AT);
    e.recordResult("control", 1000, 100, "e2", AT); // 10%
    e.recordResult("treatment", 1000, 150, "e3", AT); // 15%
    e.recordResult("treatment", 1000, 200, "e4", AT); // replace → 20%
    expect(e.results).toHaveLength(2);
    e.complete(undefined, "e5", AT);
    expect(e.status.value).toBe("completed");
    expect(e.winnerVariant).toBe("treatment");
  });

  it("rejects recording results before running", () => {
    const e = experiment();
    expect(() => e.recordResult("control", 10, 1, "e1", AT)).toThrow(BusinessRuleError);
  });

  it("pauses and resumes", () => {
    const e = experiment();
    e.start("e1", AT);
    e.pause("e2", AT);
    expect(e.status.value).toBe("paused");
    e.resume("e3", AT);
    expect(e.status.value).toBe("running");
  });
});
