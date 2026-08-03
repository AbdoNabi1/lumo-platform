import type { CartController } from "@platform/cart";
import type { Principal } from "@platform/contracts";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface CartAdminControllerDeps {
  readonly cart: CartController;
  readonly guard: AdminGuard;
}

type CartParam<M extends keyof CartController> = Parameters<CartController[M]>[0];

/**
 * Exposes the Cart context through the admin HTTP transport (the only transport built; Cart is
 * storefront-facing, so a storefront transport supersedes this later). Pure delegation — every action
 * authorizes the acting principal first (RBAC seam, ADR-0007). Cart owns cart behavior only.
 */
export class CartAdminController {
  private readonly cart: CartController;
  private readonly guard: AdminGuard;

  constructor(deps: CartAdminControllerDeps) {
    this.cart = deps.cart;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof CartController>(
    principal: Principal,
    permission: string,
    method: M,
    input: CartParam<M>,
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.cart[method] as (i: CartParam<M>) => Promise<AdminResponse>)(input);
  }

  createCart(p: Principal, i: CartParam<"create">): Promise<AdminResponse> {
    return this.guarded(p, "cart:create", "create", i);
  }
  addItem(p: Principal, i: CartParam<"add">): Promise<AdminResponse> {
    return this.guarded(p, "cart:add_item", "add", i);
  }
  removeItem(p: Principal, i: CartParam<"remove">): Promise<AdminResponse> {
    return this.guarded(p, "cart:remove_item", "remove", i);
  }
  changeQuantity(p: Principal, i: CartParam<"changeQuantity">): Promise<AdminResponse> {
    return this.guarded(p, "cart:change_quantity", "changeQuantity", i);
  }
  replaceVariant(p: Principal, i: CartParam<"replaceVariant">): Promise<AdminResponse> {
    return this.guarded(p, "cart:replace_variant", "replaceVariant", i);
  }
  clear(p: Principal, i: CartParam<"clear">): Promise<AdminResponse> {
    return this.guarded(p, "cart:clear", "clear", i);
  }
  merge(p: Principal, i: CartParam<"merge">): Promise<AdminResponse> {
    return this.guarded(p, "cart:merge", "merge", i);
  }
  lock(p: Principal, i: CartParam<"lock">): Promise<AdminResponse> {
    return this.guarded(p, "cart:lock", "lock", i);
  }
  unlock(p: Principal, i: CartParam<"unlock">): Promise<AdminResponse> {
    return this.guarded(p, "cart:unlock", "unlock", i);
  }
  saveForLater(p: Principal, i: CartParam<"saveForLater">): Promise<AdminResponse> {
    return this.guarded(p, "cart:save", "saveForLater", i);
  }
  restore(p: Principal, i: CartParam<"restore">): Promise<AdminResponse> {
    return this.guarded(p, "cart:restore", "restore", i);
  }
  expire(p: Principal, i: CartParam<"expire">): Promise<AdminResponse> {
    return this.guarded(p, "cart:expire", "expire", i);
  }
}
