export { wireReviews } from "./composition";
export type { ReviewsWiringDeps, WiredReviews } from "./composition";
export { ReviewsController } from "./interfaces/reviews.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { Review } from "./domain/review";
export type { ReviewStatusValue } from "./domain/value-objects/review-status";
export type { ReviewRepository } from "./domain/review-repository";
export type { OrdersPort, ProcessedModerationStore } from "./application/ports";
export { PrismaReviewRepository, type PrismaReviewRepositoryDeps } from "./infrastructure/prisma-review-repository";
/** Canonical integration events Reviews publishes (runtime-verified by `reviewsModule`). */
export { REVIEWS_PUBLISHED_EVENTS } from "./infrastructure/reviews-event-translator";
