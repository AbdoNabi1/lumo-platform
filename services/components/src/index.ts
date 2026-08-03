export { wireComponents } from "./composition";
export type { ComponentsWiringDeps, WiredComponents } from "./composition";
export { ComponentsController } from "./interfaces/components.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { ComponentDefinition } from "./domain/component-definition";
export type { ComponentSource, ComponentDefinitionStatus } from "./domain/component-definition";
export { ComponentSchema, PropertyDefinition, COMPONENT_CATEGORIES } from "./domain/value-objects/component-schema";
export type { ComponentCategory, PropertyType } from "./domain/value-objects/component-schema";
export { ComponentContract } from "./domain/value-objects/component-contract";
export type { ComponentContractProps } from "./domain/value-objects/component-contract";
export type { ComponentDefinitionRepository } from "./domain/repositories";
export { PrismaComponentDefinitionRepository } from "./infrastructure/prisma-repositories";
/** Canonical integration events the Component Library publishes (runtime-verified by `componentsModule`). */
export { COMPONENTS_PUBLISHED_EVENTS } from "./infrastructure/components-event-translator";
