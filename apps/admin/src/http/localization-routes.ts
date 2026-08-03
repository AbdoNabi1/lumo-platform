import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const registerBody = z.object({ code: z.string().min(1), name: z.string().min(1), direction: z.enum(["ltr", "rtl"]).optional() });
const updateLocaleBody = z.object({ code: z.string().min(1), to: z.enum(["enabled", "disabled", "default"]) });
const createSetBody = z.object({ key: z.string().min(1), defaultLocaleRef: z.string().min(1) });
const upsertBody = z.object({ key: z.string().min(1), path: z.string().min(1), localeRef: z.string().min(1), value: z.string() });
const advanceBody = z.object({ key: z.string().min(1), path: z.string().min(1), localeRef: z.string().min(1), to: z.enum(["draft", "translated", "reviewed", "published"]) });
const fallbackBody = z.object({ key: z.string().min(1), localeRefs: z.array(z.string().min(1)) });
const publishBody = z.object({ key: z.string().min(1) });

/** The v1 admin HTTP surface for Localization (Sprint 5.4): locales, translation sets, fallback chains, review. */
export function localizationRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({ method: "POST", path: "/localization/locales", version: 1, permission: "localization:locale", idempotent: true, summary: "Register a locale", schema: { body: registerBody }, handle: ({ body, context }) => admin.localization.registerLocale(context.principal, body) }),
    defineRoute({ method: "POST", path: "/localization/locales/transitions", version: 1, permission: "localization:locale", summary: "Enable/disable/default a locale", schema: { body: updateLocaleBody }, handle: ({ body, context }) => admin.localization.updateLocale(context.principal, body) }),
    defineRoute({ method: "POST", path: "/localization/sets", version: 1, permission: "localization:set", idempotent: true, summary: "Create a translation set", schema: { body: createSetBody }, handle: ({ body, context }) => admin.localization.createTranslationSet(context.principal, body) }),
    defineRoute({ method: "POST", path: "/localization/sets/translations", version: 1, permission: "localization:translate", summary: "Upsert a translation entry", schema: { body: upsertBody }, handle: ({ body, context }) => admin.localization.upsertTranslation(context.principal, body) }),
    defineRoute({ method: "POST", path: "/localization/sets/translations/transitions", version: 1, permission: "localization:translate", summary: "Advance a translation entry", schema: { body: advanceBody }, handle: ({ body, context }) => admin.localization.advanceTranslation(context.principal, body) }),
    defineRoute({ method: "POST", path: "/localization/sets/fallback", version: 1, permission: "localization:set", summary: "Set a translation set's fallback chain", schema: { body: fallbackBody }, handle: ({ body, context }) => admin.localization.setFallbackChain(context.principal, body) }),
    defineRoute({ method: "POST", path: "/localization/sets/publish", version: 1, permission: "localization:publish", summary: "Publish a translation set", schema: { body: publishBody }, handle: ({ body, context }) => admin.localization.publishTranslationSet(context.principal, body) }),
  ] as readonly RouteDefinition[];
}
