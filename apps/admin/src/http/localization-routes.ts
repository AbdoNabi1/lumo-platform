import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const createLocaleBody = z.object({
  code: z.string().min(1),
  name: z.string().min(1),
  isDefault: z.boolean(),
  fallbackLocaleRef: z.string().min(1).optional(),
});
const createTranslationSetBody = z.object({
  localeRef: z.string().min(1),
  namespace: z.string().min(1),
});
const translationSetIdParams = z.object({ translationSetId: z.string().min(1) });
const setTranslationBody = z.object({ key: z.string().min(1), value: z.string().min(1) });
const translationKeyBody = z.object({ key: z.string().min(1) });

/** The Localization admin HTTP surface (Sprint 5.4). Pure delegation. */
export function localizationRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/locales",
      version: 1,
      permission: "localization:create_locale",
      idempotent: true,
      summary: "Register a locale",
      schema: { body: createLocaleBody },
      handle: ({ body, context }) => admin.localization.createLocale(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/translation-sets",
      version: 1,
      permission: "localization:create_set",
      idempotent: true,
      summary: "Create a translation set",
      schema: { body: createTranslationSetBody },
      handle: ({ body, context }) =>
        admin.localization.createTranslationSet(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/translation-sets/:translationSetId/translations",
      version: 1,
      permission: "localization:set_translation",
      idempotent: true,
      summary: "Upsert a translation value",
      schema: { params: translationSetIdParams, body: setTranslationBody },
      handle: ({ params, body, context }) =>
        admin.localization.setTranslation(context.principal, {
          translationSetId: params.translationSetId,
          ...body,
        }),
    }),
    defineRoute({
      method: "POST",
      path: "/translation-sets/:translationSetId/translations/publish",
      version: 1,
      permission: "localization:publish_translation",
      idempotent: true,
      summary: "Publish a draft translation",
      schema: { params: translationSetIdParams, body: translationKeyBody },
      handle: ({ params, body, context }) =>
        admin.localization.publishTranslation(context.principal, {
          translationSetId: params.translationSetId,
          ...body,
        }),
    }),
  ] as readonly RouteDefinition[];
}
