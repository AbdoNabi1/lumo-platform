import type { Customer } from "./customer";

/** Persistence port for {@link Customer}. Implemented in infrastructure. The optional `tx` scopes the call to the caller's transaction (ADR-0003). */
export interface CustomerRepository {
  save(customer: Customer, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Customer | null>;
  /** Looks up a customer by their email (the natural key) — used to enforce uniqueness. */
  findByEmail(email: string, tx?: unknown): Promise<Customer | null>;
}
