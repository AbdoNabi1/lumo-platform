import type { Principal } from "@platform/contracts";
import type { ContentController } from "@platform/content";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface ContentAdminControllerDeps {
  readonly content: ContentController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof ContentController> = Parameters<ContentController[M]>[0];

/**
 * Exposes the Content Blocks context through the admin HTTP transport. Pure delegation — every action authorizes
 * the acting principal first (RBAC seam, ADR-0007). Owns reusable modular content only (decoupled from Catalog/Media).
 */
export class ContentAdminController {
  private readonly content: ContentController;
  private readonly guard: AdminGuard;

  constructor(deps: ContentAdminControllerDeps) {
    this.content = deps.content;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof ContentController>(principal: Principal, permission: string, method: M, input: Param<M>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.content[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  createContentBlock(p: Principal, i: Param<"createContentBlock">): Promise<AdminResponse> {
    return this.guarded(p, "content:create", "createContentBlock", i);
  }
  editContentBlock(p: Principal, i: Param<"editContentBlock">): Promise<AdminResponse> {
    return this.guarded(p, "content:edit", "editContentBlock", i);
  }
  advanceContentBlock(p: Principal, i: Param<"advanceContentBlock">): Promise<AdminResponse> {
    return this.guarded(p, "content:transition", "advanceContentBlock", i);
  }
  scheduleContentBlock(p: Principal, i: Param<"scheduleContentBlock">): Promise<AdminResponse> {
    return this.guarded(p, "content:schedule", "scheduleContentBlock", i);
  }
  localizeContentBlock(p: Principal, i: Param<"localizeContentBlock">): Promise<AdminResponse> {
    return this.guarded(p, "content:localize", "localizeContentBlock", i);
  }
  rollbackContentBlock(p: Principal, i: Param<"rollbackContentBlock">): Promise<AdminResponse> {
    return this.guarded(p, "content:rollback", "rollbackContentBlock", i);
  }
}
