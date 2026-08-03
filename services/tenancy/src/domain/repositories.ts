import type { Tenant } from "./tenant";
import type { Workspace } from "./workspace";

/** Persists tenants (keyed by slug). Tenant-scoped, optimistic-locked, same-tx outbox. */
export interface TenantRepository {
  save(tenant: Tenant, tx?: unknown): Promise<void>;
  findBySlug(slug: string, tx?: unknown): Promise<Tenant | null>;
  findById(id: string, tx?: unknown): Promise<Tenant | null>;
}

/** Persists workspaces (keyed by key). Tenant-scoped, optimistic-locked, same-tx outbox. */
export interface WorkspaceRepository {
  save(workspace: Workspace, tx?: unknown): Promise<void>;
  findByKey(key: string, tx?: unknown): Promise<Workspace | null>;
}
