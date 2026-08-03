import type { RecommendationModel } from "./recommendation-model";

/** Persistence port for {@link RecommendationModel}. The optional `tx` scopes the call to the caller's transaction (ADR-0003). */
export interface RecommendationModelRepository {
  save(model: RecommendationModel, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<RecommendationModel | null>;
  /** One model per key per tenant — used to create idempotently and to resolve the model for generation. */
  findByKey(modelKey: string, tx?: unknown): Promise<RecommendationModel | null>;
}
