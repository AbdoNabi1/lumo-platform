import type { Principal } from "@platform/contracts";
import type { MediaLibraryController } from "@platform/media";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface MediaLibraryAdminControllerDeps {
  readonly library: MediaLibraryController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof MediaLibraryController> = Parameters<MediaLibraryController[M]>[0];

/**
 * Exposes the Media Library through the admin HTTP transport. Pure delegation — every action authorizes the acting
 * principal first (RBAC seam, ADR-0007). Organization layer over object storage; never stores files.
 */
export class MediaLibraryAdminController {
  private readonly library: MediaLibraryController;
  private readonly guard: AdminGuard;

  constructor(deps: MediaLibraryAdminControllerDeps) {
    this.library = deps.library;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof MediaLibraryController>(principal: Principal, permission: string, method: M, input: Param<M>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.library[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  createFolder(p: Principal, i: Param<"createFolder">): Promise<AdminResponse> {
    return this.guarded(p, "media:folder", "createFolder", i);
  }
  registerMediaAsset(p: Principal, i: Param<"registerMediaAsset">): Promise<AdminResponse> {
    return this.guarded(p, "media:register", "registerMediaAsset", i);
  }
  organizeAsset(p: Principal, i: Param<"organizeAsset">): Promise<AdminResponse> {
    return this.guarded(p, "media:organize", "organizeAsset", i);
  }
  addVariant(p: Principal, i: Param<"addVariant">): Promise<AdminResponse> {
    return this.guarded(p, "media:variant", "addVariant", i);
  }
  recordUsage(p: Principal, i: Param<"recordUsage">): Promise<AdminResponse> {
    return this.guarded(p, "media:usage", "recordUsage", i);
  }
  archiveAsset(p: Principal, i: Param<"archiveAsset">): Promise<AdminResponse> {
    return this.guarded(p, "media:archive", "archiveAsset", i);
  }
}
