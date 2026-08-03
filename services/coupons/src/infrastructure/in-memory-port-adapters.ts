import type { PromotionsPort } from "../application/ports";

/**
 * In-memory {@link PromotionsPort}: reports whether an authorized promotion is active. The stub treats all
 * promotions as active unless explicitly deactivated (tests toggle via `deactivate`). Production swaps a real
 * adapter that reads Promotions.
 */
export class InMemoryPromotionsPort implements PromotionsPort {
  private readonly inactive = new Set<string>();

  deactivate(promotionRef: string): void {
    this.inactive.add(promotionRef);
  }

  async isActive(promotionRef: string): Promise<{ readonly active: boolean }> {
    return { active: !this.inactive.has(promotionRef) };
  }
}
