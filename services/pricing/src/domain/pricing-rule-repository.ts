import type { CursorPage, Paginated } from "@platform/types";
import type { PricingRule } from "./pricing-rule";

/**
 * Persistence port for {@link PricingRule}. The optional `tx` scopes the call to the caller's
 * transaction. `list` reuses `@platform/repository`'s cursor pagination (Sprint 7.0 gap-only
 * enrichment). No `delete` — deactivation is already modeled via `PricingRule.active` (avoids two
 * competing lifecycle concepts on the same aggregate).
 */
export interface PricingRuleRepository {
  save(rule: PricingRule, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<PricingRule | null>;
  list(page: CursorPage, tx?: unknown): Promise<Paginated<PricingRule>>;
}
