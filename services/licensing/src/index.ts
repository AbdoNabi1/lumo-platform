export { wireLicensing } from "./composition";
export type { LicensingWiringDeps, WiredLicensing } from "./composition";
export { LicensingController } from "./interfaces/licensing.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { Plan } from "./domain/plan";
export type { PlanTier } from "./domain/plan";
export { PlanVersion } from "./domain/plan-version";
export { PlanSections, PLAN_SECTION_NAMES } from "./domain/plan-sections";
export type { PlanSectionName } from "./domain/plan-sections";
export { PlanLimits, PlanPricing } from "./domain/value-objects/plan-spec";
export { Subscription } from "./domain/subscription";
export type { SubscriptionState } from "./domain/subscription";
export { MerchantFeatureOverride } from "./domain/merchant-feature-override";
export { MerchantCapabilities, CAPABILITY_SOURCES } from "./domain/merchant-capabilities";
export type { CapabilitySource } from "./domain/merchant-capabilities";
export { EntitlementResolver } from "./domain/entitlement-resolver";
export type { EntitlementSource } from "./domain/entitlement-resolver";
export { UsageCounter } from "./domain/usage-counter";
export { Invoice } from "./domain/invoice";
export { Credit } from "./domain/credit";
export type { BillingCollectionPort, LedgerPostingPort } from "./application/ports";
export type {
  CreditRepository,
  InvoiceRepository,
  MerchantFeatureOverrideRepository,
  PlanRepository,
  SubscriptionRepository,
  UsageCounterRepository,
} from "./domain/repositories";
export {
  PrismaCreditRepository,
  PrismaInvoiceRepository,
  PrismaMerchantFeatureOverrideRepository,
  PrismaPlanRepository,
  PrismaSubscriptionRepository,
  PrismaUsageCounterRepository,
} from "./infrastructure/prisma-repositories";
/** Canonical integration events Licensing publishes (runtime-verified by `licensingModule`). */
export { LICENSING_PUBLISHED_EVENTS } from "./infrastructure/licensing-event-translator";
