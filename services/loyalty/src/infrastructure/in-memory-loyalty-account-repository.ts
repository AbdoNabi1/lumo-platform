import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { LoyaltyAccount } from "../domain/loyalty-account";
import type { LoyaltyAccountRepository } from "../domain/loyalty-account-repository";

export interface InMemoryLoyaltyAccountRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `LoyaltyAccountRepository`. Writes the aggregate's events to the outbox on save; indexes by customer. */
export class InMemoryLoyaltyAccountRepository implements LoyaltyAccountRepository {
  private readonly store = new Map<string, LoyaltyAccount>();
  private readonly byCustomer = new Map<string, string>();
  private readonly deps: InMemoryLoyaltyAccountRepositoryDeps;

  constructor(deps: InMemoryLoyaltyAccountRepositoryDeps) {
    this.deps = deps;
  }

  async save(account: LoyaltyAccount, tx?: unknown): Promise<void> {
    this.store.set(account.id.toString(), account);
    this.byCustomer.set(account.customerRef, account.id.toString());
    await this.deps.outbox.write(account.pullDomainEvents(), this.deps.context, tx);
  }

  async findById(id: string): Promise<LoyaltyAccount | null> {
    return this.store.get(id) ?? null;
  }

  async findByCustomerRef(customerRef: string): Promise<LoyaltyAccount | null> {
    const id = this.byCustomer.get(customerRef);
    return id !== undefined ? (this.store.get(id) ?? null) : null;
  }
}
