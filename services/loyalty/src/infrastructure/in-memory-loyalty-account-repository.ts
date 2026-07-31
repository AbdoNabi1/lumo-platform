import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { LoyaltyAccount } from "../domain/loyalty-account";
import type { LoyaltyAccountRepository } from "../domain/loyalty-account-repository";

export interface InMemoryLoyaltyAccountRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `LoyaltyAccountRepository`. Persists the aggregate and writes events to the outbox on save. */
export class InMemoryLoyaltyAccountRepository implements LoyaltyAccountRepository {
  private readonly store = new Map<string, LoyaltyAccount>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryLoyaltyAccountRepositoryDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(account: LoyaltyAccount, tx?: unknown): Promise<void> {
    this.store.set(account.id.toString(), account);
    await this.outbox.write(account.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<LoyaltyAccount | null> {
    return this.store.get(id) ?? null;
  }

  async findByCustomerRef(customerRef: string): Promise<LoyaltyAccount | null> {
    for (const account of this.store.values()) {
      if (account.customerRef === customerRef) return account;
    }
    return null;
  }
}
