export { wireTenancy } from "./composition";
export type { TenancyWiringDeps, WiredTenancy } from "./composition";
export { TenancyController } from "./interfaces/tenancy.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { Tenant } from "./domain/tenant";
export type { TenantStatus, IsolationTier } from "./domain/tenant";
export { Workspace } from "./domain/workspace";
export type { WorkspaceEnv, WorkspaceStatus } from "./domain/workspace";
export { TenantSlug } from "./domain/value-objects/tenant-slug";
export type { TenantRepository, WorkspaceRepository } from "./domain/repositories";
export { PrismaTenantRepository, PrismaWorkspaceRepository } from "./infrastructure/prisma-repositories";
/** Canonical integration events Tenancy publishes (runtime-verified by `tenancyModule`). */
export { TENANCY_PUBLISHED_EVENTS } from "./infrastructure/tenancy-event-translator";
