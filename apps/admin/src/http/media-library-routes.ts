import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const createFolderBody = z.object({
  name: z.string().min(1),
  parentFolderRef: z.string().min(1).optional(),
});
const folderIdParams = z.object({ folderId: z.string().min(1) });
const registerMediaAssetBody = z.object({
  name: z.string().min(1),
  storageKey: z.string().min(1),
  folderRef: z.string().min(1).optional(),
});
const mediaAssetIdParams = z.object({ mediaAssetId: z.string().min(1) });

/** The Media Library admin HTTP surface (Sprint 5.4). Pure delegation. */
export function mediaLibraryRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/media/folders",
      version: 1,
      permission: "media_library:create_folder",
      idempotent: true,
      summary: "Create an organizational folder",
      schema: { body: createFolderBody },
      handle: ({ body, context }) => admin.mediaLibrary.createFolder(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/media/folders/:folderId/archive",
      version: 1,
      permission: "media_library:archive_folder",
      idempotent: true,
      summary: "Archive a folder",
      schema: { params: folderIdParams },
      handle: ({ params, context }) => admin.mediaLibrary.archiveFolder(context.principal, params),
    }),
    defineRoute({
      method: "POST",
      path: "/media/assets",
      version: 1,
      permission: "media_library:register_asset",
      idempotent: true,
      summary: "Register a media asset (verifies object existence first)",
      schema: { body: registerMediaAssetBody },
      handle: ({ body, context }) => admin.mediaLibrary.registerMediaAsset(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/media/assets/:mediaAssetId/archive",
      version: 1,
      permission: "media_library:archive_asset",
      idempotent: true,
      summary: "Archive a media asset",
      schema: { params: mediaAssetIdParams },
      handle: ({ params, context }) =>
        admin.mediaLibrary.archiveMediaAsset(context.principal, params),
    }),
    defineRoute({
      method: "GET",
      path: "/media/assets/:mediaAssetId/download-url",
      version: 1,
      permission: "media_library:get_download_url",
      summary: "Issue a download URL for a media asset",
      schema: { params: mediaAssetIdParams },
      handle: ({ params, context }) => admin.mediaLibrary.getDownloadUrl(context.principal, params),
    }),
  ] as readonly RouteDefinition[];
}
