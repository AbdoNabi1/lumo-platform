import type { Principal } from "@platform/contracts";
import type { InventoryController, WarehouseController } from "@platform/inventory";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface InventoryAdminControllerDeps {
  readonly inventory: InventoryController;
  readonly warehouses: WarehouseController;
  readonly guard: AdminGuard;
}

/**
 * Wires the **Inventory** admin screen to the Inventory context. Pure delegation — receive/adjust/
 * reserve/release, plus commit + multi-warehouse transfer (Sprint 4.3) and the warehouse registry.
 * Every action authorizes the acting principal first (RBAC seam, ADR-0007). Stock math stays inside
 * Inventory; this facade owns no calculation.
 */
export class InventoryAdminController {
  private readonly inventory: InventoryController;
  private readonly warehouses: WarehouseController;
  private readonly guard: AdminGuard;

  constructor(deps: InventoryAdminControllerDeps) {
    this.inventory = deps.inventory;
    this.warehouses = deps.warehouses;
    this.guard = deps.guard;
  }

  async receiveStock(
    principal: Principal,
    input: Parameters<InventoryController["receive"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "inventory:receive");
    if (denied) return denied;
    return this.inventory.receive(input);
  }

  async adjustStock(
    principal: Principal,
    input: Parameters<InventoryController["adjust"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "inventory:adjust");
    if (denied) return denied;
    return this.inventory.adjust(input);
  }

  async reserveStock(
    principal: Principal,
    input: Parameters<InventoryController["reserve"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "inventory:reserve");
    if (denied) return denied;
    return this.inventory.reserve(input);
  }

  async releaseReservation(
    principal: Principal,
    input: Parameters<InventoryController["release"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "inventory:release");
    if (denied) return denied;
    return this.inventory.release(input);
  }

  async commitReservation(
    principal: Principal,
    input: Parameters<InventoryController["commit"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "inventory:commit");
    if (denied) return denied;
    return this.inventory.commit(input);
  }

  async transferStock(
    principal: Principal,
    input: Parameters<InventoryController["transfer"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "inventory:transfer");
    if (denied) return denied;
    return this.inventory.transfer(input);
  }

  async listInventory(
    principal: Principal,
    input: Parameters<InventoryController["list"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "inventory:read");
    if (denied) return denied;
    return this.inventory.list(input);
  }

  async registerWarehouse(
    principal: Principal,
    input: Parameters<WarehouseController["register"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "warehouses:create");
    if (denied) return denied;
    return this.warehouses.register(input);
  }

  async deactivateWarehouse(
    principal: Principal,
    input: Parameters<WarehouseController["deactivate"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "warehouses:deactivate");
    if (denied) return denied;
    return this.warehouses.deactivate(input);
  }
}
