export { wireContent } from "./composition";
export type { ContentWiringDeps, WiredContent } from "./composition";
export { ContentController } from "./interfaces/content.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { ContentBlock } from "./domain/content-block";
export type { ContentSource } from "./domain/content-block";
export { BlockBody, CONTENT_BLOCK_KINDS } from "./domain/value-objects/block-body";
export type { ContentBlockKind } from "./domain/value-objects/block-body";
export type { ContentStatusValue } from "./domain/value-objects/content-status";
export type { ContentBlockRepository } from "./domain/repositories";
export { PrismaContentBlockRepository } from "./infrastructure/prisma-repositories";
/** Canonical integration events Content publishes (runtime-verified by `contentModule`). */
export { CONTENT_PUBLISHED_EVENTS } from "./infrastructure/content-event-translator";
