import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const assetType = z.enum(["image", "video", "document", "svg", "icon", "audio", "other"]);
const folderBody = z.object({ key: z.string().min(1), name: z.string().min(1), parentRef: z.string().optional() });
const registerBody = z.object({ key: z.string().min(1), storageKey: z.string().min(1), assetType, contentType: z.string().min(1), folderRef: z.string().optional(), metadata: z.record(z.string(), z.string()).optional() });
const organizeBody = z.object({ key: z.string().min(1), moveToFolder: z.string().nullable().optional(), addTags: z.array(z.string()).optional(), addToCollection: z.string().optional(), markReady: z.boolean().optional() });
const variantBody = z.object({ key: z.string().min(1), name: z.string().min(1), storageKey: z.string().min(1), format: z.string().min(1), width: z.number().int().positive().optional(), height: z.number().int().positive().optional(), preset: z.object({ name: z.string(), format: z.string(), width: z.number().int().positive().optional(), height: z.number().int().positive().optional(), quality: z.number().int().positive().optional() }).optional() });
const usageBody = z.object({ key: z.string().min(1), refType: z.string().min(1), ref: z.string().min(1), remove: z.boolean().optional() });
const archiveBody = z.object({ key: z.string().min(1) });

/** The v1 admin HTTP surface for the Media Library (Sprint 5.4): folders, asset registration, variants, usage. */
export function mediaLibraryRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({ method: "POST", path: "/media/folders", version: 1, permission: "media:folder", idempotent: true, summary: "Create a media folder", schema: { body: folderBody }, handle: ({ body, context }) => admin.mediaLibrary.createFolder(context.principal, body) }),
    defineRoute({ method: "POST", path: "/media/assets", version: 1, permission: "media:register", idempotent: true, summary: "Register a stored object into the library", schema: { body: registerBody }, handle: ({ body, context }) => admin.mediaLibrary.registerMediaAsset(context.principal, body) }),
    defineRoute({ method: "POST", path: "/media/assets/organize", version: 1, permission: "media:organize", summary: "Organize an asset (folder/tags/collection/ready)", schema: { body: organizeBody }, handle: ({ body, context }) => admin.mediaLibrary.organizeAsset(context.principal, body) }),
    defineRoute({ method: "POST", path: "/media/assets/variants", version: 1, permission: "media:variant", summary: "Add a responsive variant to an asset", schema: { body: variantBody }, handle: ({ body, context }) => admin.mediaLibrary.addVariant(context.principal, body) }),
    defineRoute({ method: "POST", path: "/media/assets/usage", version: 1, permission: "media:usage", summary: "Record or remove a usage reference", schema: { body: usageBody }, handle: ({ body, context }) => admin.mediaLibrary.recordUsage(context.principal, body) }),
    defineRoute({ method: "POST", path: "/media/assets/archive", version: 1, permission: "media:archive", summary: "Archive an asset", schema: { body: archiveBody }, handle: ({ body, context }) => admin.mediaLibrary.archiveAsset(context.principal, body) }),
  ] as readonly RouteDefinition[];
}
