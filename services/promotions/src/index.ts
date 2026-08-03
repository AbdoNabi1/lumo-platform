export { wirePromotions } from "./composition";
export type { PromotionsWiringDeps, WiredPromotions } from "./composition";
export { CheckPromotionActive, EvaluatePromotion } from "./application/promotion.use-cases";
export type {
  PromotionRef,
  CheckPromotionActiveOutput,
  EvaluatePromotionInput,
  EvaluatePromotionOutput,
} from "./application/promotion.use-cases";
export { PromotionsController } from "./interfaces/promotions.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { Promotion } from "./domain/promotion";
export type { PromotionStatusValue } from "./domain/value-objects/promotion-status";
export { PromotionReward } from "./domain/value-objects/promotion-rule";
export type { PromotionRepository } from "./domain/promotion-repository";
export {
  PrismaPromotionRepository,
  type PrismaPromotionRepositoryDeps,
} from "./infrastructure/prisma-promotion-repository";
/** Canonical integration events Promotions publishes (runtime-verified by `promotionsModule`). */
export { PROMOTIONS_PUBLISHED_EVENTS } from "./infrastructure/promotions-event-translator";
