export { wirePages } from "./composition";
export type { PagesWiringDeps, WiredPages } from "./composition";
export { PagesController } from "./interfaces/pages.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { Page, PAGE_KINDS } from "./domain/page";
export type { PageKind, PageStatus, PageSource } from "./domain/page";
export { Template } from "./domain/template";
export { RoutePath } from "./domain/value-objects/route-path";
export type { PageRepository, TemplateRepository } from "./domain/repositories";
export { PrismaPageRepository, PrismaTemplateRepository } from "./infrastructure/prisma-repositories";
/** Canonical integration events Dynamic Pages publishes (runtime-verified by `pagesModule`). */
export { PAGES_PUBLISHED_EVENTS } from "./infrastructure/pages-event-translator";
