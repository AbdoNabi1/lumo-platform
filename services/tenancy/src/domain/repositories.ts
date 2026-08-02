import type { Tenant } from "./tenant";
import type { Workspace } from "./workspace";

export interface TenantRepository {
  save(tenant: Tenant, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Tenant | null>;
  findBySlug(slug: string, tx?: unknown): Promise<Tenant | null>;
}

export interface WorkspaceRepository {
  save(workspace: Workspace, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<Workspace | null>;
  findByTenantRefAndName(tenantRef: string, name: string, tx?: unknown): Promise<Workspace | null>;
}
