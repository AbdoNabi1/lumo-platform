import type { LoyaltyAccount } from "./loyalty-account";

/** Persistence port for {@link LoyaltyAccount}. The optional `tx` scopes the call to the caller's transaction (ADR-0003). */
export interface LoyaltyAccountRepository {
  save(account: LoyaltyAccount, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<LoyaltyAccount | null>;
  /** One account per customer per tenant — used to open idempotently and to look up a wallet. */
  findByCustomerRef(customerRef: string, tx?: unknown): Promise<LoyaltyAccount | null>;
}
