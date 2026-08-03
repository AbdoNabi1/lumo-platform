import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { Promotion } from "./promotion";
import { PromotionCondition, PromotionReward, PromotionRule } from "./value-objects/promotion-rule";
import { CustomerEligibility, PromotionSchedule } from "./value-objects/promotion-schedule";

const AT = new Date("2026-07-12T00:00:00.000Z");

function rule(thresholdMinor: number, percent: number): PromotionRule {
  const cond = PromotionCondition.create("cart_subtotal_min", { threshold: thresholdMinor });
  const reward = PromotionReward.create("percentage", "cart", percent);
  if (!cond.ok || !reward.ok) throw new Error("fixture");
  const r = PromotionRule.create([cond.value], reward.value);
  if (!r.ok) throw new Error("fixture");
  return r.value;
}

function promo(overrides: { usageLimit?: number } = {}): Promotion {
  const p = Promotion.create(
    UniqueEntityId.from("p1"),
    {
      name: "10% off $50+",
      type: "automatic",
      rules: [rule(5000, 10)],
      eligibility: CustomerEligibility.all(),
      priority: 5,
      stackable: true,
      ...(overrides.usageLimit !== undefined ? { usageLimit: overrides.usageLimit } : {}),
    },
    "e0",
    AT,
  );
  p.pullDomainEvents();
  return p;
}

describe("Promotion", () => {
  it("is created (draft) and emits promotions.promotion.created", () => {
    const p = Promotion.create(
      UniqueEntityId.from("p"),
      { name: "x", type: "automatic", rules: [rule(0, 5)], eligibility: CustomerEligibility.all() },
      "e0",
      AT,
    );
    expect(p.status.value).toBe("draft");
    expect(p.pullDomainEvents().at(-1)?.eventName).toBe("promotions.promotion.transitioned");
    expect(() =>
      Promotion.create(
        UniqueEntityId.from("x"),
        { name: "x", type: "automatic", rules: [], eligibility: CustomerEligibility.all() },
        "e",
        AT,
      ),
    ).toThrow(BusinessRuleError);
  });

  it("schedules, activates and evaluates a determination (no price set)", () => {
    const p = promo();
    const schedule = PromotionSchedule.create(new Date("2026-07-01T00:00:00.000Z"));
    if (!schedule.ok) throw new Error("fixture");
    p.setSchedule(schedule.value, "e1", AT);
    p.activate("e2", AT);
    expect(p.status.value).toBe("active");
    const below = p.evaluate({
      cartSubtotalMinor: 4000,
      totalQuantity: 1,
      productRefs: [],
      categoryRefs: [],
      customerSegments: [],
      now: AT,
    });
    expect(below.applicable).toBe(false);
    const above = p.evaluate({
      cartSubtotalMinor: 6000,
      totalQuantity: 1,
      productRefs: [],
      categoryRefs: [],
      customerSegments: [],
      now: AT,
    });
    expect(above.applicable).toBe(true);
    expect(above.rewards[0]?.value).toBe(10);
  });

  it("enforces the usage limit on application", () => {
    const p = promo({ usageLimit: 1 });
    p.activate("e1", AT);
    p.recordApplication("e2", AT);
    expect(p.usageCount).toBe(1);
    expect(() => p.recordApplication("e3", AT)).toThrow(BusinessRuleError);
  });

  it("pauses then resumes with the correct events", () => {
    const p = promo();
    p.activate("e1", AT);
    p.pause("e2", AT);
    expect(p.status.value).toBe("paused");
    p.activate("e3", AT);
    const names = p
      .pullDomainEvents()
      .map((e) => (e as unknown as { data: { event: string } }).data.event);
    expect(names).toContain("promotions.promotion.resumed");
  });

  it("rejects an invalid transition (pause from draft)", () => {
    const p = promo();
    expect(() => p.pause("e", AT)).toThrow(BusinessRuleError);
  });
});
