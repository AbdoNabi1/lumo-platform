import type { Principal } from "@platform/contracts";
import type { NotificationsController } from "@platform/notifications";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface NotificationsAdminControllerDeps {
  readonly notifications: NotificationsController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof NotificationsController> = Parameters<NotificationsController[M]>[0];

/**
 * Exposes the Notifications context through the admin HTTP transport (the only transport built; the provider
 * callback receiver + the outbound provider adapters are the worker's concern). Pure delegation — every action
 * authorizes the acting principal first (RBAC seam, ADR-0007). Notifications owns the delivery lifecycle only:
 * it never sends email/SMS/push or calls any external provider from the domain — delivery is only via ports.
 */
export class NotificationsAdminController {
  private readonly notifications: NotificationsController;
  private readonly guard: AdminGuard;

  constructor(deps: NotificationsAdminControllerDeps) {
    this.notifications = deps.notifications;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof NotificationsController>(
    principal: Principal,
    permission: string,
    method: M,
    input: Param<M>,
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.notifications[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  create(p: Principal, i: Param<"create">): Promise<AdminResponse> {
    return this.guarded(p, "notifications:create", "create", i);
  }
  queue(p: Principal, i: Param<"queue">): Promise<AdminResponse> {
    return this.guarded(p, "notifications:queue", "queue", i);
  }
  send(p: Principal, i: Param<"send">): Promise<AdminResponse> {
    return this.guarded(p, "notifications:send", "send", i);
  }
  retry(p: Principal, i: Param<"retry">): Promise<AdminResponse> {
    return this.guarded(p, "notifications:retry", "retry", i);
  }
  advance(p: Principal, i: Param<"advance">): Promise<AdminResponse> {
    return this.guarded(p, "notifications:transition", "advance", i);
  }
  callback(p: Principal, i: Param<"callback">): Promise<AdminResponse> {
    return this.guarded(p, "notifications:callback", "callback", i);
  }
}
