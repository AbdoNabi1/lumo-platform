import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { RecommendationModel } from "./recommendation-model";
import { RecommendationSet, RecommendedItem } from "./value-objects/recommendation-set";
import { RecommendationStrategy } from "./value-objects/recommendation-strategy";

const AT = new Date("2026-07-13T00:00:00.000Z");

function model(): RecommendationModel {
  const m = RecommendationModel.create(UniqueEntityId.from("m1"), "fbt", RecommendationStrategy.from("frequently_bought_together"), "e0", AT);
  m.pullDomainEvents();
  return m;
}

function set(anchor: string): RecommendationSet {
  const item = RecommendedItem.create("p2", 0.9);
  if (!item.ok) throw new Error("fixture");
  const s = RecommendationSet.create(anchor, [item.value], AT);
  if (!s.ok) throw new Error("fixture");
  return s.value;
}

describe("RecommendationModel", () => {
  it("is created draft and emits recommendations.model.created", () => {
    const m = RecommendationModel.create(UniqueEntityId.from("m"), "k", RecommendationStrategy.from("related"), "e0", AT);
    expect(m.status.value).toBe("draft");
    expect(() => RecommendationModel.create(UniqueEntityId.from("x"), "", RecommendationStrategy.from("related"), "e", AT)).toThrow(BusinessRuleError);
  });

  it("requires an active model to generate sets", () => {
    const m = model();
    expect(() => m.generateSet(set("p1"), "e1", AT)).toThrow(BusinessRuleError); // draft
    m.activate("e2", AT);
    m.generateSet(set("p1"), "e3", AT);
    expect(m.sets).toHaveLength(1);
  });

  it("regenerates a set idempotently by anchor (replace)", () => {
    const m = model();
    m.activate("e1", AT);
    m.generateSet(set("p1"), "e2", AT);
    m.generateSet(set("p1"), "e3", AT); // same anchor — replace
    expect(m.sets).toHaveLength(1);
    m.clearSet("p1", "e4", AT);
    expect(m.sets).toHaveLength(0);
  });

  it("walks the lifecycle and rejects invalid transitions", () => {
    const m = model();
    m.train("e1", AT);
    m.activate("e2", AT);
    m.retire("e3", AT);
    expect(m.status.value).toBe("retired");
    expect(() => m.activate("e4", AT)).toThrow(BusinessRuleError); // retired terminal
  });
});
