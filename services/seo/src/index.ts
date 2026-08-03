export { wireSeo } from "./composition";
export type { SeoWiringDeps, WiredSeo } from "./composition";
export { SeoController } from "./interfaces/seo.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { SeoProfile } from "./domain/seo-profile";
export { Redirect } from "./domain/redirect";
export { Sitemap } from "./domain/sitemap";
export { RobotsPolicy } from "./domain/robots-policy";
export type { RobotsRule } from "./domain/robots-policy";
export { RobotsDirective, SitemapEntry } from "./domain/value-objects/seo";
export type { RedirectKind } from "./domain/value-objects/seo";
export type { RedirectRepository, RobotsPolicyRepository, SeoProfileRepository, SitemapRepository } from "./domain/repositories";
export {
  PrismaRedirectRepository,
  PrismaRobotsPolicyRepository,
  PrismaSeoProfileRepository,
  PrismaSitemapRepository,
} from "./infrastructure/prisma-repositories";
/** Canonical integration events SEO publishes (runtime-verified by `seoModule`). */
export { SEO_PUBLISHED_EVENTS } from "./infrastructure/seo-event-translator";
