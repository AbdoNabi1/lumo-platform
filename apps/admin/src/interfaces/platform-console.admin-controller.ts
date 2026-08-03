import type { Principal } from "@platform/contracts";
import type { PlatformConsoleController } from "@platform/platform-console";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface PlatformConsoleAdminControllerDeps {
  readonly console: PlatformConsoleController;
  readonly guard: AdminGuard;
}

/**
 * Exposes the Platform Console (Lumo-internal read-model) through the admin transport. Read-only, gated by a
 * platform-staff permission (ADR-0007). Owns no business logic — it returns projected KPIs (ADR-0018 addendum-2 §J).
 */
export class PlatformConsoleAdminController {
  private readonly console: PlatformConsoleController;
  private readonly guard: AdminGuard;

  constructor(deps: PlatformConsoleAdminControllerDeps) {
    this.console = deps.console;
    this.guard = deps.guard;
  }

  async kpis(principal: Principal): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "platform:kpis");
    if (denied) return denied;
    return this.console.kpis();
  }
}
