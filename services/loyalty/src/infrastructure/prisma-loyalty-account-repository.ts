import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { LoyaltyAccount } from "../domain/loyalty-account";
import type { LoyaltyAccountRepository } from "../domain/loyalty-account-repository";
import { LoyaltyAccountMapper } from "./loyalty-account.mapper";

export interface PrismaLoyaltyAccountRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

/**
 * Production `LoyaltyAccountRepository` on the `loyalty` schema. Optimistic locking + same-transaction outbox
 * per ADR-0003. The transaction ledger is stored as JSONB on the single row — read as a unit.
 */
export class PrismaLoyaltyAccountRepository implements LoyaltyAccountRepository {
  private readonly deps: PrismaLoyaltyAccountRepositoryDeps;

  constructor(deps: PrismaLoyaltyAccountRepositoryDeps) {
    this.deps = deps;
  }

  async save(account: LoyaltyAccount, tx?: unknown): Promise<void> {
    const client = this.requireTx(tx);
    const tenantId = this.deps.tenantId;
    const id = account.id.toString();

    if (account.version === 0) {
      await client.loyaltyAccount.create({ data: LoyaltyAccountMapper.toRow(account, tenantId) });
    } else {
      const updated = await client.loyaltyAccount.updateMany({
        where: { id, tenantId, version: account.version },
        data: { ...LoyaltyAccountMapper.toUpdate(account), version: { increment: 1 } },
      });
      if (updated.count === 0) {
        throw new ConcurrencyError(`LoyaltyAccount ${id} was modified concurrently (expected version ${account.version})`);
      }
    }
    await this.deps.outbox.write(account.pullDomainEvents(), this.deps.context, client);
  }

  async findById(id: string, tx?: unknown): Promise<LoyaltyAccount | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.loyaltyAccount.findFirst({ where: { id, tenantId: this.deps.tenantId } });
    return row === null ? null : LoyaltyAccountMapper.toDomain(row);
  }

  async findByCustomerRef(customerRef: string, tx?: unknown): Promise<LoyaltyAccount | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.loyaltyAccount.findFirst({ where: { tenantId: this.deps.tenantId, customerRef } });
    return row === null ? null : LoyaltyAccountMapper.toDomain(row);
  }

  private requireTx(tx: unknown): TransactionClient {
    if (tx === undefined || tx === null) {
      throw new Error("PrismaLoyaltyAccountRepository.save requires the unit of work's transaction client (ADR-0003).");
    }
    return tx as TransactionClient;
  }
}
