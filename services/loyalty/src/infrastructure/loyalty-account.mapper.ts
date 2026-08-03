import { UniqueEntityId } from "@platform/domain";
import { LoyaltyAccount } from "../domain/loyalty-account";
import { LoyaltyTransaction, type LoyaltyTransactionKind } from "../domain/loyalty-transaction";
import { AccountStatus, type AccountStatusValue } from "../domain/value-objects/account-status";
import { RewardTier } from "../domain/value-objects/reward-tier";

export interface LoyaltyAccountRow {
  readonly id: string;
  readonly customerRef: string;
  readonly balance: number;
  readonly lifetimeEarned: number;
  readonly tier: string;
  readonly status: string;
  readonly transactions: unknown;
  readonly version: number;
}

interface StoredTransaction { readonly id: string; readonly kind: string; readonly points: number; readonly ref?: string; readonly idempotencyKey: string; readonly occurredAt: string }

function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Persistence ↔ aggregate mapping for {@link LoyaltyAccount}. Mapping only — no I/O. */
export class LoyaltyAccountMapper {
  static toDomain(row: LoyaltyAccountRow): LoyaltyAccount {
    const transactions = toArray(row.transactions).map((raw) => {
      const t = raw as StoredTransaction;
      return LoyaltyTransaction.create(UniqueEntityId.from(t.id), t.kind as LoyaltyTransactionKind, t.points, t.idempotencyKey, new Date(t.occurredAt), t.ref);
    });
    return LoyaltyAccount.reconstitute(
      UniqueEntityId.from(row.id),
      {
        customerRef: row.customerRef,
        balance: row.balance,
        lifetimeEarned: row.lifetimeEarned,
        tier: RewardTier.forLifetimeEarned(row.lifetimeEarned),
        status: AccountStatus.from(row.status as AccountStatusValue),
        version: row.version,
      },
      { transactions },
    );
  }

  static toRow(account: LoyaltyAccount, tenantId: string) {
    return { id: account.id.toString(), tenantId, version: 1, customerRef: account.customerRef, ...LoyaltyAccountMapper.fields(account) };
  }

  static toUpdate(account: LoyaltyAccount) {
    return LoyaltyAccountMapper.fields(account);
  }

  private static fields(account: LoyaltyAccount) {
    return {
      balance: account.balance,
      lifetimeEarned: account.lifetimeEarned,
      tier: account.tier.name,
      status: account.status.value,
      transactions: account.transactions.map((t) => ({ id: t.id.toString(), kind: t.kind, points: t.points, ...(t.ref !== undefined ? { ref: t.ref } : {}), idempotencyKey: t.idempotencyKey, occurredAt: t.occurredAt.toISOString() })),
    };
  }
}
