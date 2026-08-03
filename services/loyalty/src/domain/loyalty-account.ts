import { AggregateRoot, BusinessRuleError, UniqueEntityId } from "@platform/domain";
import { LoyaltyTransitioned, type LoyaltyEventName } from "./events/loyalty-transitioned.event";
import { LoyaltyTransaction, type LoyaltyTransactionKind } from "./loyalty-transaction";
import { AccountStatus, canTransitionAccount, type AccountStatusValue } from "./value-objects/account-status";
import { LoyaltyPoint } from "./value-objects/loyalty-point";
import type { Reward } from "./value-objects/reward";
import { RewardTier } from "./value-objects/reward-tier";

interface LoyaltyAccountProps {
  readonly customerRef: string;
  balance: LoyaltyPoint;
  lifetimeEarned: number;
  tier: RewardTier;
  status: AccountStatus;
  readonly transactions: LoyaltyTransaction[];
}

/**
 * The loyalty account aggregate — the source of truth for a customer's points wallet, transaction ledger and
 * reward tier. Earn/spend/cashback/referral are idempotent (keyed) ledger entries. It NEVER captures payments
 * (points are not money) and rewards NEVER modify orders directly (redeeming a reward emits an event only).
 */
export class LoyaltyAccount extends AggregateRoot<LoyaltyAccountProps> {
  static open(id: UniqueEntityId, customerRef: string, eventId: string, occurredAt: Date): LoyaltyAccount {
    if (customerRef.trim().length === 0) throw new BusinessRuleError("A loyalty account needs a customer reference");
    const account = new LoyaltyAccount(
      { customerRef, balance: LoyaltyPoint.zero(), lifetimeEarned: 0, tier: RewardTier.forLifetimeEarned(0), status: AccountStatus.active(), transactions: [] },
      id,
    );
    account.emit("loyalty.account.opened", 0, eventId, occurredAt);
    return account;
  }

  /** Rebuilds a persisted account — no events, `version` carried (ADR-0003, G-12). */
  static reconstitute(
    id: UniqueEntityId,
    base: { readonly customerRef: string; readonly balance: number; readonly lifetimeEarned: number; readonly tier: RewardTier; readonly status: AccountStatus; readonly version: number },
    extras: { readonly transactions?: readonly LoyaltyTransaction[] } = {},
  ): LoyaltyAccount {
    return new LoyaltyAccount(
      { customerRef: base.customerRef, balance: LoyaltyPoint.from(base.balance), lifetimeEarned: base.lifetimeEarned, tier: base.tier, status: base.status, transactions: [...(extras.transactions ?? [])] },
      id,
      base.version,
    );
  }

  /** Earns points (kind `earn`/`cashback`/`referral`). Idempotent by key; recomputes the tier. Returns whether applied. */
  earn(points: number, kind: Extract<LoyaltyTransactionKind, "earn" | "cashback" | "referral">, idempotencyKey: string, eventId: string, occurredAt: Date, ref?: string): boolean {
    if (this.isDuplicate(idempotencyKey)) return false;
    this.requireActive();
    const amount = this.positivePoints(points);
    this.record(kind, amount.amount, idempotencyKey, occurredAt, ref);
    this.props.balance = this.props.balance.plus(amount);
    this.props.lifetimeEarned += amount.amount;
    const event: LoyaltyEventName = kind === "referral" ? "loyalty.referral.rewarded" : "loyalty.points.earned";
    this.emit(event, amount.amount, eventId, occurredAt);
    this.recomputeTier(eventId, occurredAt);
    return true;
  }

  /** Spends points (wallet debit). Idempotent by key; requires sufficient balance. Returns whether applied. */
  spend(points: number, idempotencyKey: string, eventId: string, occurredAt: Date, ref?: string): boolean {
    if (this.isDuplicate(idempotencyKey)) return false;
    this.requireActive();
    const amount = this.positivePoints(points);
    if (this.props.balance.isLessThan(amount)) throw new BusinessRuleError("Insufficient points balance");
    this.record("spend", amount.amount, idempotencyKey, occurredAt, ref);
    this.props.balance = this.props.balance.minus(amount);
    this.emit("loyalty.points.spent", -amount.amount, eventId, occurredAt);
    return true;
  }

  /** Redeems a reward by spending its points cost — emits `reward.redeemed` (never modifies an order). */
  redeemReward(reward: Reward, idempotencyKey: string, eventId: string, occurredAt: Date): boolean {
    if (this.isDuplicate(idempotencyKey)) return false;
    this.requireActive();
    const cost = this.positivePoints(reward.pointsCost);
    if (this.props.balance.isLessThan(cost)) throw new BusinessRuleError("Insufficient points balance for reward");
    this.record("redeem", cost.amount, idempotencyKey, occurredAt, reward.rewardKey);
    this.props.balance = this.props.balance.minus(cost);
    this.emit("loyalty.reward.redeemed", -cost.amount, eventId, occurredAt);
    return true;
  }

  suspend(eventId: string, occurredAt: Date): void { this.apply("suspended", "loyalty.account.suspended", eventId, occurredAt); }
  resume(eventId: string, occurredAt: Date): void { this.apply("active", "loyalty.account.opened", eventId, occurredAt); }
  close(eventId: string, occurredAt: Date): void { this.apply("closed", "loyalty.account.closed", eventId, occurredAt); }

  get customerRef(): string { return this.props.customerRef; }
  get balance(): number { return this.props.balance.amount; }
  get lifetimeEarned(): number { return this.props.lifetimeEarned; }
  get tier(): RewardTier { return this.props.tier; }
  get status(): AccountStatus { return this.props.status; }
  get transactions(): readonly LoyaltyTransaction[] { return this.props.transactions; }

  private recomputeTier(eventId: string, occurredAt: Date): void {
    const next = RewardTier.forLifetimeEarned(this.props.lifetimeEarned);
    if (this.props.tier.isBelow(next)) {
      this.props.tier = next;
      this.emit("loyalty.tier.upgraded", 0, `${eventId}-tier`, occurredAt);
    }
  }

  private isDuplicate(idempotencyKey: string): boolean {
    return this.props.transactions.some((t) => t.idempotencyKey === idempotencyKey);
  }

  private positivePoints(points: number): LoyaltyPoint {
    const result = LoyaltyPoint.create(points);
    if (!result.ok || result.value.amount === 0) throw new BusinessRuleError("Points must be a positive integer");
    return result.value;
  }

  private requireActive(): void {
    if (this.props.status.value !== "active") throw new BusinessRuleError(`Loyalty account is not active (is "${this.props.status.value}")`);
  }

  private record(kind: LoyaltyTransactionKind, points: number, idempotencyKey: string, occurredAt: Date, ref?: string): void {
    this.props.transactions.push(LoyaltyTransaction.create(UniqueEntityId.from(`${idempotencyKey}-txn`), kind, points, idempotencyKey, occurredAt, ref));
  }

  private apply(to: AccountStatusValue, event: LoyaltyEventName, eventId: string, occurredAt: Date): void {
    if (!canTransitionAccount(this.props.status.value, to)) {
      throw new BusinessRuleError(`Loyalty account cannot transition from "${this.props.status.value}" to "${to}"`);
    }
    this.props.status = AccountStatus.from(to);
    this.emit(event, 0, eventId, occurredAt);
  }

  private emit(event: LoyaltyEventName, delta: number, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(
      new LoyaltyTransitioned(
        { eventId, aggregateId: this.id, occurredAt },
        { accountId: this.id.toString(), customerRef: this.props.customerRef, event, status: this.props.status.value, balance: this.props.balance.amount, tier: this.props.tier.name, delta },
      ),
    );
  }
}
