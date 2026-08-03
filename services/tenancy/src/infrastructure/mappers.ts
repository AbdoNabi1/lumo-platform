import { UniqueEntityId } from "@platform/domain";
import { Tenant, type IsolationTier, type TenantStatus } from "../domain/tenant";
import { TenantSlug } from "../domain/value-objects/tenant-slug";
import { WorkspaceConfig, type WorkspaceConfigProps } from "../domain/value-objects/workspace-config";
import { Workspace, type WorkspaceEnv, type WorkspaceStatus } from "../domain/workspace";

export interface TenantRow {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly status: string;
  readonly isolationTier: string;
  readonly branding: unknown;
  readonly subscriptionRef: string | null;
  readonly version: number;
}

export interface WorkspaceRow {
  readonly id: string;
  readonly key: string;
  readonly tenantRef: string;
  readonly name: string;
  readonly env: string;
  readonly status: string;
  readonly config: unknown;
  readonly version: number;
}

function toRecord(value: unknown): Readonly<Record<string, string>> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, string>) : {};
}

/** Persistence ↔ aggregate mapping for {@link Tenant}. */
export class TenantMapper {
  static toDomain(row: TenantRow): Tenant {
    return Tenant.reconstitute(UniqueEntityId.from(row.id), { slug: TenantSlug.from(row.slug), name: row.name, status: row.status as TenantStatus, isolationTier: row.isolationTier as IsolationTier, branding: toRecord(row.branding), subscriptionRef: row.subscriptionRef, version: row.version });
  }

  static toRow(tenant: Tenant, tenantId: string) {
    return { id: tenant.id.toString(), tenantId, version: 1, slug: tenant.slug.value, isolationTier: tenant.isolationTier, ...TenantMapper.fields(tenant) };
  }

  static toUpdate(tenant: Tenant) {
    return TenantMapper.fields(tenant);
  }

  private static fields(tenant: Tenant) {
    return { name: tenant.name, status: tenant.status, branding: { ...tenant.branding }, subscriptionRef: tenant.subscriptionRef };
  }
}

/** Persistence ↔ aggregate mapping for {@link Workspace}. */
export class WorkspaceMapper {
  static toDomain(row: WorkspaceRow): Workspace {
    const raw = (row.config ?? {}) as Partial<WorkspaceConfigProps>;
    return Workspace.reconstitute(UniqueEntityId.from(row.id), { key: row.key, tenantRef: row.tenantRef, name: row.name, env: row.env as WorkspaceEnv, status: row.status as WorkspaceStatus, version: row.version }, { config: WorkspaceConfig.create(raw) });
  }

  static toRow(workspace: Workspace, tenantId: string) {
    return { id: workspace.id.toString(), tenantId, version: 1, key: workspace.key, tenantRef: workspace.tenantRef, env: workspace.env, ...WorkspaceMapper.fields(workspace) };
  }

  static toUpdate(workspace: Workspace) {
    return WorkspaceMapper.fields(workspace);
  }

  private static fields(workspace: Workspace) {
    const c = workspace.config;
    return {
      name: workspace.name,
      status: workspace.status,
      config: { themeRef: c.themeRef, logoRef: c.logoRef, domain: c.domain, locale: c.locale, defaultLanguage: c.defaultLanguage, currency: c.currency, timezone: c.timezone, markets: [...c.markets], branding: { ...c.branding }, regionalSettings: { ...c.regionalSettings } },
    };
  }
}
