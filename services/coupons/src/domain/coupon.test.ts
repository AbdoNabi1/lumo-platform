import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { Coupon } from "./coupon";
import { CouponCode } from "./value-objects/coupon-code";

const AT = new Date("2026-07-12T00:00:00.000Z");

function code(v: string): CouponCode {
  const c = CouponCode.create(v);
  if (!c.ok) throw new Error("fixture");
  return c.value;
}

function coupon(
  overrides: { type?: "single_use" | "multi_use"; usageLimit?: number; expiresAt?: Date } = {},
): Coupon {
  const c = Coupon.issue(
    UniqueEntityId.from("c1"),
    {
      code: code("save10"),
      promotionRef: "promo-1",
      type: overrides.type ?? "multi_use",
      scope: "public",
      ...(overrides.usageLimit !== undefined ? { usageLimit: overrides.usageLimit } : {}),
      ...(overrides.expiresAt !== undefined ? { expiresAt: overrides.expiresAt } : {}),
    },
    "e0",
    AT,
  );
  c.pullDomainEvents();
  return c;
}

describe("Coupon", () => {
  it("normalizes the code and issues active", () => {
    expect(code("save10").value).toBe("SAVE10");
    expect(coupon().status.value).toBe("active");
    expect(() =>
      Coupon.issue(
        UniqueEntityId.from("x"),
        { code: code("abc"), promotionRef: "", type: "multi_use", scope: "public" },
        "e",
        AT,
      ),
    ).toThrow(BusinessRuleError);
  });

  it("redeems idempotently and depletes at the limit", () => {
    const c = coupon({ usageLimit: 1 });
    expect(c.redeem("cust-1", "k1", "e1", AT)).toBe(true);
    expect(c.redeem("cust-1", "k1", "e2", AT)).toBe(false); // idempotent replay
    expect(c.status.value).toBe("depleted");
    expect(() => c.redeem("cust-2", "k3", "e3", AT)).toThrow(BusinessRuleError); // depleted
  });

  it("rejects an expired redemption", () => {
    const c = coupon({ expiresAt: new Date("2026-07-11T00:00:00.000Z") });
    expect(() => c.redeem("cust-1", "k1", "e1", AT)).toThrow(BusinessRuleError);
  });
});
