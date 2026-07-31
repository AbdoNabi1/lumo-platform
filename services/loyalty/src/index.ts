export { wireLoyalty } from "./composition";
export type { LoyaltyWiringDeps, WiredLoyalty } from "./composition";
export { LoyaltyController } from "./interfaces/loyalty.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { LoyaltyAccount } from "./domain/loyalty-account";
export type { LoyaltyAccountRepository } from "./domain/loyalty-account-repository";
export { RewardTier } from "./domain/value-objects/reward-tier";
export {
  PrismaLoyaltyAccountRepository,
  type PrismaLoyaltyAccountRepositoryDeps,
} from "./infrastructure/prisma-loyalty-account-repository";
export { LOYALTY_PUBLISHED_EVENTS } from "./infrastructure/loyalty-event-translator";
