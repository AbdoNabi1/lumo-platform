import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const createProfileBody = z.object({ targetRef: z.string().min(1), title: z.string(), description: z.string() });
const updateProfileBody = z.object({ targetRef: z.string().min(1), title: z.string().optional(), description: z.string().optional(), canonicalUrl: z.string().nullable().optional(), robots: z.object({ index: z.boolean(), follow: z.boolean() }).optional(), openGraph: z.record(z.string(), z.string()).optional(), twitter: z.record(z.string(), z.string()).optional(), jsonLd: z.string().nullable().optional(), localeRef: z.string().optional(), publish: z.boolean().optional() });
const createRedirectBody = z.object({ fromPath: z.string().min(1), toPath: z.string().min(1), kind: z.enum(["permanent", "temporary"]).optional() });
const updateRedirectBody = z.object({ fromPath: z.string().min(1), to: z.enum(["retarget", "disable", "enable"]), toPath: z.string().optional(), kind: z.enum(["permanent", "temporary"]).optional() });
const sitemapBody = z.object({ key: z.string().min(1), localeRef: z.string().optional(), entries: z.array(z.object({ loc: z.string().min(1), changefreq: z.string().optional(), priority: z.number().optional(), lastmod: z.string().optional() })) });
const robotsBody = z.object({ key: z.string().min(1), rules: z.array(z.object({ userAgent: z.string(), allow: z.array(z.string()), disallow: z.array(z.string()) })), sitemapUrl: z.string().optional() });

/** The v1 admin HTTP surface for SEO (Sprint 5.4): profiles (canonical/OG/Twitter/JSON-LD/robots), redirects, sitemaps. */
export function seoRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({ method: "POST", path: "/seo/profiles", version: 1, permission: "seo:profile", idempotent: true, summary: "Create an SEO profile", schema: { body: createProfileBody }, handle: ({ body, context }) => admin.seo.createSeoProfile(context.principal, body) }),
    defineRoute({ method: "POST", path: "/seo/profiles/updates", version: 1, permission: "seo:profile", summary: "Update SEO metadata (and optionally publish)", schema: { body: updateProfileBody }, handle: ({ body, context }) => admin.seo.updateSeoProfile(context.principal, body) }),
    defineRoute({ method: "POST", path: "/seo/redirects", version: 1, permission: "seo:redirect", idempotent: true, summary: "Create a redirect rule", schema: { body: createRedirectBody }, handle: ({ body, context }) => admin.seo.createRedirect(context.principal, body) }),
    defineRoute({ method: "POST", path: "/seo/redirects/updates", version: 1, permission: "seo:redirect", summary: "Retarget/disable/enable a redirect", schema: { body: updateRedirectBody }, handle: ({ body, context }) => admin.seo.updateRedirect(context.principal, body) }),
    defineRoute({ method: "POST", path: "/seo/sitemaps", version: 1, permission: "seo:sitemap", summary: "Generate a sitemap", schema: { body: sitemapBody }, handle: ({ body, context }) => admin.seo.generateSitemap(context.principal, body) }),
    defineRoute({ method: "POST", path: "/seo/robots", version: 1, permission: "seo:robots", summary: "Update the robots policy", schema: { body: robotsBody }, handle: ({ body, context }) => admin.seo.updateRobotsPolicy(context.principal, body) }),
  ] as readonly RouteDefinition[];
}
