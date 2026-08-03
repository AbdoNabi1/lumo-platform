export { wireExperimentation } from "./composition";
export type { ExperimentationWiringDeps, WiredExperimentation } from "./composition";
export { ExperimentationController } from "./interfaces/experimentation.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { Experiment } from "./domain/experiment";
export type { ExperimentStatusValue } from "./domain/value-objects/experiment-status";
export type { ExperimentRepository } from "./domain/experiment-repository";
export { PrismaExperimentRepository, type PrismaExperimentRepositoryDeps } from "./infrastructure/prisma-experiment-repository";
/** Canonical integration events Experimentation publishes (runtime-verified by `experimentationModule`). */
export { EXPERIMENTATION_PUBLISHED_EVENTS } from "./infrastructure/experimentation-event-translator";
