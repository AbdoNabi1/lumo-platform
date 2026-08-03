import { describe, expect, it } from "vitest";
import { BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { LoyaltyAccount } from "./loyalty-account";
import { Reward } from "./value-objects/reward";

const AT = new Date("2026-07-12T00:00:00.000Z");

function account(): LoyaltyAccount {
  const a = LoyaltyAccount.open(UniqueEntityId.from("a1"), "cust-1", "e0", AT);
  a.pullDomainEvents();
  return a;
}

describe("LoyaltyAccount", () => {
  it("opens active at bronze with a zero balance", () => {
    const a = LoyaltyAccount.open(UniqueEntityId.from("a"), "cust-1", "e0", AT);
    expect(a.status.value).toBe("active");
    expect(a.balance).toBe(0);
    expect(a.tier.name).toBe("bronze");
    expect(() => LoyaltyAccount.open(UniqueEntityId.from("x"), "", "e", AT)).toThrow(BusinessRuleError);
  });

  it("earns idempotently and upgrades the tier", () => {
    const a = account();
    expect(a.earn(1000, "earn", "k1", "e1", AT)).toBe(true);
    expect(a.earn(1000, "earn", "k1", "e2", AT)).toBe(false); // idempotent replay
    expect(a.balance).toBe(1000);
    expect(a.tier.name).toBe("silver");
    const names = a.pullDomainEvents().map((e) => (e as unknown as { data: { event: string } }).data.event);
    expect(names).toContain("loyalty.tier.upgraded");
  });

  it("spends points and rejects overspend", () => {
    const a = account();
    a.earn(500, "earn", "k1", "e1", AT);
    expect(a.spend(200, "k2", "e2", AT)).toBe(true);
    expect(a.balance).toBe(300);
    expect(() => a.spend(1000, "k3", "e3", AT)).toThrow(BusinessRuleError);
  });

  it("redeems a reward by spending its cost (never touches an order)", () => {
    const a = account();
    a.earn(300, "earn", "k1", "e1", AT);
    const reward = Reward.create("free_shipping", 250);
    if (!reward.ok) throw new Error("fixture");
    a.redeemReward(reward.value, "k2", "e2", AT);
    expect(a.balance).toBe(50);
    const names = a.pullDomainEvents().map((e) => (e as unknown as { data: { event: string } }).data.event);
    expect(names).toContain("loyalty.reward.redeemed");
  });

  it("blocks activity on a suspended account", () => {
    const a = account();
    a.suspend("e1", AT);
    expect(() => a.earn(100, "earn", "k1", "e2", AT)).toThrow(BusinessRuleError);
  });
});
