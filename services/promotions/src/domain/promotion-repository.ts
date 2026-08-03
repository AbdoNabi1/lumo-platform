import type { Promotion } from "./promotion";

/** Persistence port for {@link Promotion}. The optional `tx` scopes the call to the caller's transaction (ADR-0003). */
export interface PromotionRepository {
  save(promotion: Promotion, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Promotion | null>;
}
