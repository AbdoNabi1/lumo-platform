import type { PaymentIntent } from "./payment-intent";

/** Persistence port for {@link PaymentIntent}. Implemented in infrastructure. The optional `tx` scopes the call to the caller's transaction (ADR-0003). */
export interface PaymentIntentRepository {
  save(intent: PaymentIntent, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<PaymentIntent | null>;
}
