import type { Principal } from "@platform/contracts";
import type { SearchController } from "@platform/search";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface SearchAdminControllerDeps {
  readonly search: SearchController;
  readonly guard: AdminGuard;
}

type Param<M extends keyof SearchController> = Parameters<SearchController[M]>[0];

/**
 * Exposes the Search context through the admin HTTP transport. Pure delegation — every action authorizes the
 * acting principal first (RBAC seam, ADR-0007). Search owns the index only (Catalog is the source of truth).
 */
export class SearchAdminController {
  private readonly search: SearchController;
  private readonly guard: AdminGuard;

  constructor(deps: SearchAdminControllerDeps) {
    this.search = deps.search;
    this.guard = deps.guard;
  }

  private async guarded<M extends keyof SearchController>(principal: Principal, permission: string, method: M, input: Param<M>): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, permission);
    if (denied) return denied;
    return (this.search[method] as (i: Param<M>) => Promise<AdminResponse>)(input);
  }

  create(p: Principal, i: Param<"create">): Promise<AdminResponse> {
    return this.guarded(p, "search:create_index", "create", i);
  }
  indexDocument(p: Principal, i: Param<"indexDocument">): Promise<AdminResponse> {
    return this.guarded(p, "search:index", "indexDocument", i);
  }
  removeDocument(p: Principal, i: Param<"removeDocument">): Promise<AdminResponse> {
    return this.guarded(p, "search:index", "removeDocument", i);
  }
  synonym(p: Principal, i: Param<"synonym">): Promise<AdminResponse> {
    return this.guarded(p, "search:config", "synonym", i);
  }
  suggestion(p: Principal, i: Param<"suggestion">): Promise<AdminResponse> {
    return this.guarded(p, "search:config", "suggestion", i);
  }
  query(p: Principal, i: Param<"query">): Promise<AdminResponse> {
    return this.guarded(p, "search:query", "query", i);
  }
  advance(p: Principal, i: Param<"advance">): Promise<AdminResponse> {
    return this.guarded(p, "search:transition", "advance", i);
  }
}
