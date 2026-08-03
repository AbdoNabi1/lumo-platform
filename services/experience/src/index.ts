export { wireExperience } from "./composition";
export type { ExperienceWiringDeps, WiredExperience } from "./composition";
export { ExperienceController } from "./interfaces/experience.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { Experience } from "./domain/experience";
export type { ExperienceType, ExperienceSource } from "./domain/experience";
export { Canvas } from "./domain/value-objects/canvas";
export type { CanvasShape, SectionShape, SlotShape, ComponentInstanceShape } from "./domain/value-objects/canvas";
export type { ExperienceStatusValue } from "./domain/value-objects/experience-status";
export type { ExperienceRepository } from "./domain/repositories";
export { PrismaExperienceRepository } from "./infrastructure/prisma-repositories";
/** Canonical integration events the Experience Builder publishes (runtime-verified by `experienceModule`). */
export { EXPERIENCE_PUBLISHED_EVENTS } from "./infrastructure/experience-event-translator";
