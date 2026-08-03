import type { Principal } from "@platform/contracts";
import type { FeatureRegistryController } from "@platform/feature-registry";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface FeatureRegistryAdminControllerDeps {
  readonly featureRegistry: FeatureRegistryController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof FeatureRegistryController> = Parameters<FeatureRegistryController[M]>[0];

/**
 * Exposes the Feature Registry's read side (P1.1 Control Plane) through the admin HTTP transport —
 * this context had zero HTTP exposure at all before Phase 8.1, despite already having a complete
 * read/query application layer (`list`/`resolve`/`analyzeGraph`/`listBundles`/`validate`, all reused
 * verbatim). Write-side actions (register/edit-draft/declare-dependencies/advance/replace/bundle
 * CRUD) stay unexposed here — this pass is read-only, matching the sprint's gap-only scope; a
 * dedicated Control Plane admin screen is future work.
 */
export class FeatureRegistryAdminController {
  private readonly featureRegistry: FeatureRegistryController;
  private readonly guard: AdminGuard;

  constructor(deps: FeatureRegistryAdminControllerDeps) {
    this.featureRegistry = deps.featureRegistry;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof FeatureRegistryController>(
    principal: Principal,
    permission: string,
    method: M,
    input: Param<M>,
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.featureRegistry[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  list(p: Principal, i: Param<"list">): Promise<AdminResponse> {
    return this.guarded(p, "feature-registry:read", "list", i);
  }

  resolve(p: Principal, i: Param<"resolve">): Promise<AdminResponse> {
    return this.guarded(p, "feature-registry:read", "resolve", i);
  }

  analyzeGraph(p: Principal, i: Param<"analyzeGraph">): Promise<AdminResponse> {
    return this.guarded(p, "feature-registry:read", "analyzeGraph", i);
  }

  async listBundles(principal: Principal): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "feature-registry:read");
    if (denied) return denied;
    return this.featureRegistry.listBundles();
  }

  async validate(principal: Principal): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "feature-registry:read");
    if (denied) return denied;
    return this.featureRegistry.validate();
  }
}
