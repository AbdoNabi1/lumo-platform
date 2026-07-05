import type { CategoryController, ProductController } from "@platform/catalog";
import type { Principal } from "@platform/contracts";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface ProductsAdminControllerDeps {
  readonly products: ProductController;
  readonly categories: CategoryController;
  readonly guard: AdminGuard;
}

/**
 * Wires the frozen **Products** admin screen to the Catalog context. Pure delegation — no business
 * behaviour is added or changed; input/output types come straight from the Catalog controllers.
 * Every action authorizes the acting principal first (RBAC seam, ADR-0007; permissive until real
 * RBAC lands).
 */
export class ProductsAdminController {
  private readonly products: ProductController;
  private readonly categories: CategoryController;
  private readonly guard: AdminGuard;

  constructor(deps: ProductsAdminControllerDeps) {
    this.products = deps.products;
    this.categories = deps.categories;
    this.guard = deps.guard;
  }

  async createProduct(
    principal: Principal,
    input: Parameters<ProductController["create"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "products:create");
    if (denied) return denied;
    return this.products.create(input);
  }

  async publishProduct(
    principal: Principal,
    input: Parameters<ProductController["publish"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "products:publish");
    if (denied) return denied;
    return this.products.publish(input);
  }

  async updateProduct(
    principal: Principal,
    input: Parameters<ProductController["update"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "products:update");
    if (denied) return denied;
    return this.products.update(input);
  }

  async createCategory(
    principal: Principal,
    input: Parameters<CategoryController["create"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "categories:create");
    if (denied) return denied;
    return this.categories.create(input);
  }
}
