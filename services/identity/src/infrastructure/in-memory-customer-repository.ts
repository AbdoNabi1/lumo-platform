import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { Customer } from "../domain/customer";
import type { CustomerRepository } from "../domain/customer-repository";

export interface InMemoryCustomerRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/**
 * In-memory `CustomerRepository`. Persists the aggregate and writes its events to the outbox on
 * save. The email lookup scans the store (acceptable for the in-memory adapter).
 */
export class InMemoryCustomerRepository implements CustomerRepository {
  private readonly store = new Map<string, Customer>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryCustomerRepositoryDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(customer: Customer, tx?: unknown): Promise<void> {
    this.store.set(customer.id.toString(), customer);
    await this.outbox.write(customer.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<Customer | null> {
    return this.store.get(id) ?? null;
  }

  async findByEmail(email: string): Promise<Customer | null> {
    for (const customer of this.store.values()) {
      if (customer.email.value === email) {
        return customer;
      }
    }
    return null;
  }
}
