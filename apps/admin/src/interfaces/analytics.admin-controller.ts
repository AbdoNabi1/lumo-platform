import type { Principal } from "@platform/contracts";
import type { AnalyticsConsoleController } from "@platform/analytics";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface AnalyticsAdminControllerDeps {
  readonly analytics: AnalyticsConsoleController;
  readonly guard: AdminGuard;
}

/**
 * Wires Analytics' semantic-layer catalog (metrics/dimensions, D-064) to the admin transport
 * (Phase 9 hardening — this context previously had zero HTTP exposure). Pure delegation to
 * `AnalyticsConsoleController` — no new read logic. Catalog-only: query execution is out of scope
 * (see the controller's own doc for why), so there is nothing here beyond listing/reading
 * definitions.
 */
export class AnalyticsAdminController {
  private readonly analytics: AnalyticsConsoleController;
  private readonly guard: AdminGuard;

  constructor(deps: AnalyticsAdminControllerDeps) {
    this.analytics = deps.analytics;
    this.guard = deps.guard;
  }

  async listMetrics(principal: Principal): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "analytics:read");
    if (denied) return denied;
    return this.analytics.listMetrics();
  }

  async getMetric(
    principal: Principal,
    input: Parameters<AnalyticsConsoleController["getMetric"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "analytics:read");
    if (denied) return denied;
    return this.analytics.getMetric(input);
  }

  async listDimensions(principal: Principal): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "analytics:read");
    if (denied) return denied;
    return this.analytics.listDimensions();
  }

  async getDimension(
    principal: Principal,
    input: Parameters<AnalyticsConsoleController["getDimension"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "analytics:read");
    if (denied) return denied;
    return this.analytics.getDimension(input);
  }
}
