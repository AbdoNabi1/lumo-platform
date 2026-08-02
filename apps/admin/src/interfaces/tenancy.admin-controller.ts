import type { Principal } from "@platform/contracts";
import type { TenancyController } from "@platform/tenancy";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface TenancyAdminControllerDeps {
  readonly tenancy: TenancyController;
  readonly guard: AdminGuard;
}

/** Wires the Tenancy admin screen to the Tenancy context (Sprint 5.5/5.6). Pure delegation; every action authorizes first (RBAC seam, ADR-0007). */
export class TenancyAdminController {
  private readonly tenancy: TenancyController;
  private readonly guard: AdminGuard;

  constructor(deps: TenancyAdminControllerDeps) {
    this.tenancy = deps.tenancy;
    this.guard = deps.guard;
  }

  async createTenant(
    principal: Principal,
    input: Parameters<TenancyController["createTenant"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "tenancy:create");
    if (denied) return denied;
    return this.tenancy.createTenant(input);
  }

  async activateTenant(
    principal: Principal,
    input: Parameters<TenancyController["activateTenant"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "tenancy:update");
    if (denied) return denied;
    return this.tenancy.activateTenant(input);
  }

  async suspendTenant(
    principal: Principal,
    input: Parameters<TenancyController["suspendTenant"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "tenancy:update");
    if (denied) return denied;
    return this.tenancy.suspendTenant(input);
  }

  async cancelTenant(
    principal: Principal,
    input: Parameters<TenancyController["cancelTenant"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "tenancy:update");
    if (denied) return denied;
    return this.tenancy.cancelTenant(input);
  }

  async rebrandTenant(
    principal: Principal,
    input: Parameters<TenancyController["rebrandTenant"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "tenancy:update");
    if (denied) return denied;
    return this.tenancy.rebrandTenant(input);
  }

  async createWorkspace(
    principal: Principal,
    input: Parameters<TenancyController["createWorkspace"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "tenancy:create");
    if (denied) return denied;
    return this.tenancy.createWorkspace(input);
  }

  async archiveWorkspace(
    principal: Principal,
    input: Parameters<TenancyController["archiveWorkspace"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "tenancy:update");
    if (denied) return denied;
    return this.tenancy.archiveWorkspace(input);
  }

  async configureWorkspace(
    principal: Principal,
    input: Parameters<TenancyController["configureWorkspace"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "tenancy:update");
    if (denied) return denied;
    return this.tenancy.configureWorkspace(input);
  }
}
