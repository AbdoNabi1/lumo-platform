export { wireFeatureFlags } from "./composition";
export type { FeatureFlagsWiringDeps, WiredFeatureFlags } from "./composition";
export { FeatureFlagsController } from "./interfaces/feature-flags.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { FeatureFlag } from "./domain/feature-flag";
export type { FlagStatusValue } from "./domain/value-objects/flag-status";
export type { FeatureFlagRepository } from "./domain/feature-flag-repository";
export type {
  FlagOutput,
  ListFeatureFlagsInput,
  ListFeatureFlagsOutput,
} from "./application/feature-flag.use-cases";
export { AggregateFeatureFlags } from "./infrastructure/aggregate-feature-flags";
export { PrismaFeatureFlagRepository, type PrismaFeatureFlagRepositoryDeps } from "./infrastructure/prisma-feature-flag-repository";
/** Canonical integration events Feature Flags publishes (runtime-verified by `featureFlagsModule`). */
export { FEATURE_FLAGS_PUBLISHED_EVENTS } from "./infrastructure/feature-flags-event-translator";
