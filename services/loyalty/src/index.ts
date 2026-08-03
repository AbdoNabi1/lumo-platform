export { wireLoyalty } from "./composition";
export type { LoyaltyWiringDeps, WiredLoyalty } from "./composition";
export { LoyaltyController } from "./interfaces/loyalty.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { LoyaltyAccount } from "./domain/loyalty-account";
export type { AccountStatusValue } from "./domain/value-objects/account-status";
export type { LoyaltyAccountRepository } from "./domain/loyalty-account-repository";
export { PrismaLoyaltyAccountRepository, type PrismaLoyaltyAccountRepositoryDeps } from "./infrastructure/prisma-loyalty-account-repository";
/** Canonical integration events Loyalty publishes (runtime-verified by `loyaltyModule`). */
export { LOYALTY_PUBLISHED_EVENTS } from "./infrastructure/loyalty-event-translator";
