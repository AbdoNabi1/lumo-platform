import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const setSeoProfileBody = z.object({
  pageRef: z.string().min(1),
  title: z.string().min(1).optional(),
  description: z.string().min(1).optional(),
  canonicalUrl: z.string().min(1).optional(),
  ogImageRef: z.string().min(1).optional(),
});
const createRedirectBody = z.object({
  fromPath: z.string().min(1),
  toPath: z.string().min(1),
  statusCode: z.union([z.literal(301), z.literal(302)]),
});
const createSitemapBody = z.object({ name: z.string().min(1) });
const sitemapIdParams = z.object({ sitemapId: z.string().min(1) });
const regenerateSitemapBody = z.object({ urls: z.array(z.string().min(1)) });
const setRobotsPolicyBody = z.object({
  userAgent: z.string().min(1),
  rules: z.array(z.object({ type: z.enum(["allow", "disallow"]), path: z.string().min(1) })),
});

/** The SEO admin HTTP surface (Sprint 5.4). Pure delegation. */
export function seoRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/seo/profiles",
      version: 1,
      permission: "seo:set_profile",
      idempotent: true,
      summary: "Create or update a page's SEO profile",
      schema: { body: setSeoProfileBody },
      handle: ({ body, context }) => admin.seo.setSeoProfile(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/seo/redirects",
      version: 1,
      permission: "seo:create_redirect",
      idempotent: true,
      summary: "Create a redirect rule",
      schema: { body: createRedirectBody },
      handle: ({ body, context }) => admin.seo.createRedirect(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/seo/sitemaps",
      version: 1,
      permission: "seo:create_sitemap",
      idempotent: true,
      summary: "Create a sitemap",
      schema: { body: createSitemapBody },
      handle: ({ body, context }) => admin.seo.createSitemap(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/seo/sitemaps/:sitemapId/regenerate",
      version: 1,
      permission: "seo:regenerate_sitemap",
      idempotent: true,
      summary: "Regenerate a sitemap's URL list",
      schema: { params: sitemapIdParams, body: regenerateSitemapBody },
      handle: ({ params, body, context }) =>
        admin.seo.regenerateSitemap(context.principal, { sitemapId: params.sitemapId, ...body }),
    }),
    defineRoute({
      method: "POST",
      path: "/seo/robots-policies",
      version: 1,
      permission: "seo:set_robots_policy",
      idempotent: true,
      summary: "Create or update a robots policy",
      schema: { body: setRobotsPolicyBody },
      handle: ({ body, context }) => admin.seo.setRobotsPolicy(context.principal, body),
    }),
  ] as readonly RouteDefinition[];
}
