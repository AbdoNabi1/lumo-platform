export { wireRecommendations } from "./composition";
export type { RecommendationsWiringDeps, WiredRecommendations } from "./composition";
export { RecommendationsController } from "./interfaces/recommendations.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { RecommendationModel } from "./domain/recommendation-model";
export type { ModelStatusValue } from "./domain/value-objects/model-status";
export type { RecommendationModelRepository } from "./domain/recommendation-model-repository";
export type { ProcessedInteractionStore } from "./application/ports";
export { PrismaRecommendationModelRepository, type PrismaRecommendationModelRepositoryDeps } from "./infrastructure/prisma-recommendation-model-repository";
/** Canonical integration events Recommendations publishes (runtime-verified by `recommendationsModule`). */
export { RECOMMENDATIONS_PUBLISHED_EVENTS } from "./infrastructure/recommendations-event-translator";
