import type { Principal } from "@platform/contracts";
import type { InventoryController } from "@platform/inventory";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface InventoryAdminControllerDeps {
  readonly inventory: InventoryController;
  readonly guard: AdminGuard;
}

/**
 * Wires the frozen **Inventory** admin screen to the Inventory context. Pure delegation — the
 * screen's `adjust` action maps to `AdjustInventory`, plus receive/reserve/release. Every action
 * authorizes the acting principal first (RBAC seam, ADR-0007; permissive until real RBAC lands).
 * (Multi-warehouse transfers are a later growth-module concern, not built.)
 */
export class InventoryAdminController {
  private readonly inventory: InventoryController;
  private readonly guard: AdminGuard;

  constructor(deps: InventoryAdminControllerDeps) {
    this.inventory = deps.inventory;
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
}
