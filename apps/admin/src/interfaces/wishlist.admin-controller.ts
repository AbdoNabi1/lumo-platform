import type { Principal } from "@platform/contracts";
import type { WishlistController } from "@platform/wishlist";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface WishlistAdminControllerDeps {
  readonly wishlist: WishlistController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof WishlistController> = Parameters<WishlistController[M]>[0];

/**
 * Exposes the Wishlist context through the admin HTTP transport. Pure delegation — every action authorizes the
 * acting principal first (RBAC seam, ADR-0007). Wishlist owns no product data; move-to-cart is a port call.
 */
export class WishlistAdminController {
  private readonly wishlist: WishlistController;
  private readonly guard: AdminGuard;

  constructor(deps: WishlistAdminControllerDeps) {
    this.wishlist = deps.wishlist;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof WishlistController>(principal: Principal, permission: string, method: M, input: Param<M>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.wishlist[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  create(p: Principal, i: Param<"create">): Promise<AdminResponse> {
    return this.guarded(p, "wishlist:create", "create", i);
  }
  addItem(p: Principal, i: Param<"addItem">): Promise<AdminResponse> {
    return this.guarded(p, "wishlist:add_item", "addItem", i);
  }
  removeItem(p: Principal, i: Param<"removeItem">): Promise<AdminResponse> {
    return this.guarded(p, "wishlist:remove_item", "removeItem", i);
  }
  moveToCart(p: Principal, i: Param<"moveToCart">): Promise<AdminResponse> {
    return this.guarded(p, "wishlist:move_to_cart", "moveToCart", i);
  }
  share(p: Principal, i: Param<"share">): Promise<AdminResponse> {
    return this.guarded(p, "wishlist:share", "share", i);
  }
  archive(p: Principal, i: Param<"archive">): Promise<AdminResponse> {
    return this.guarded(p, "wishlist:archive", "archive", i);
  }
}
