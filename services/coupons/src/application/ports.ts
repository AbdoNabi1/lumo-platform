/**
 * Outbound ports (hexagonal) — Coupons REFERENCES Promotions; it never implements it. A coupon only authorizes
 * a promotion, so on redemption it verifies (through this port) that the promotion is active. It computes no
 * discount itself. In-memory stubs live in `infrastructure/`; production swaps the real adapter.
 */

/** Promotions owns promotion state — Coupons only asks whether the authorized promotion is currently active. */
export interface PromotionsPort {
  isActive(promotionRef: string): Promise<{ readonly active: boolean }>;
}
