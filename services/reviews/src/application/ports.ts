/**
 * Outbound ports (hexagonal) — Reviews REFERENCES these contexts; it never implements them. Orders determines
 * whether a review is a verified purchase (Reviews never reads the order itself). `ProcessedModerationStore`
 * makes moderation callbacks replay-safe. In-memory stubs live in `infrastructure/`; production swaps the real
 * adapters. Reviews never modifies products (Catalog owns products) — there is no write port to Catalog.
 */

/** Orders owns the purchase lifecycle — Reviews only asks whether the customer purchased the product. */
export interface OrdersPort {
  hasPurchased(input: { readonly customerRef: string; readonly productRef: string }): Promise<{ readonly purchased: boolean }>;
}

/** Replay-safe moderation idempotency: `claim` returns false when this `actionId` was already processed. */
export interface ProcessedModerationStore {
  claim(actionId: string): Promise<boolean>;
}
