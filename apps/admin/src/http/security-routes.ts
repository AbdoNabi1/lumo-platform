import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const tenantQuery = z.object({ tenantRef: z.string().optional() });

/**
 * The v1 admin HTTP surface for Security's Platform Console read models (ADR-0023, Part 10) — pure
 * delegation to `SecurityAdminController`; this context had zero HTTP exposure at all before Phase
 * 8.1, despite already having a complete, purpose-built read-model layer. Read-only — every command
 * (principal/credential/session/role/policy lifecycle, incidents, ...) stays unexposed here.
 */
export function securityRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  const tenantRef = (query: { readonly tenantRef?: string }): string | null => query.tenantRef ?? null;
  return [
    defineRoute({ method: "GET", path: "/security/identity-overview", version: 1, permission: "security:read", summary: "Principal population overview (human/non-human, by status)", schema: {}, handle: ({ context }) => admin.security.identityOverview(context.principal) }),
    defineRoute({ method: "GET", path: "/security/permission-explorer", version: 1, permission: "security:read", summary: "Roles + policies summary (RBAC/ABAC discovery)", schema: {}, handle: ({ context }) => admin.security.permissionExplorer(context.principal) }),
    defineRoute({ method: "GET", path: "/security/audit-explorer", version: 1, permission: "security:read", summary: "WORM audit timeline + chain-integrity verification", schema: { querystring: tenantQuery }, handle: ({ query, context }) => admin.security.auditExplorer(context.principal, tenantRef(query)) }),
    defineRoute({ method: "GET", path: "/security/dashboard", version: 1, permission: "security:read", summary: "Security telemetry metrics + audit chain status", schema: { querystring: tenantQuery }, handle: ({ query, context }) => admin.security.securityDashboard(context.principal, tenantRef(query)) }),
    defineRoute({ method: "GET", path: "/security/device-explorer", version: 1, permission: "security:read", summary: "Registered devices with trust level + reputation", schema: {}, handle: ({ context }) => admin.security.deviceExplorer(context.principal) }),
    defineRoute({ method: "GET", path: "/security/machine-identity-explorer", version: 1, permission: "security:read", summary: "Non-human (machine) identities with budgets/quotas", schema: {}, handle: ({ context }) => admin.security.machineIdentityExplorer(context.principal) }),
    defineRoute({ method: "GET", path: "/security/registry-explorer", version: 1, permission: "security:read", summary: "Versioned security registries (auth/mfa methods, permissions, policy fragments, compliance controls)", schema: {}, handle: ({ context }) => admin.security.registryExplorer(context.principal) }),
    defineRoute({ method: "GET", path: "/security/incident-explorer", version: 1, permission: "security:read", summary: "Security incidents by severity/status", schema: {}, handle: ({ context }) => admin.security.incidentExplorer(context.principal) }),
    defineRoute({ method: "GET", path: "/security/trust-center", version: 1, permission: "security:read", summary: "Composite security posture score (Trust Center)", schema: { querystring: tenantQuery }, handle: ({ query, context }) => admin.security.trustCenter(context.principal, tenantRef(query)) }),
    defineRoute({ method: "GET", path: "/security/analytics", version: 1, permission: "security:read", summary: "Named security metric rollups + risk distribution", schema: {}, handle: ({ context }) => admin.security.securityAnalytics(context.principal) }),
    defineRoute({ method: "GET", path: "/security/session-explorer", version: 1, permission: "security:read", summary: "Sessions with derived suspicious flags + rollups", schema: {}, handle: ({ context }) => admin.security.sessionExplorer(context.principal) }),
    defineRoute({ method: "GET", path: "/security/policy-explorer", version: 1, permission: "security:read", summary: "Policies with versions + reusable fragments", schema: {}, handle: ({ context }) => admin.security.policyExplorer(context.principal) }),
    defineRoute({ method: "GET", path: "/security/risk-explorer", version: 1, permission: "security:read", summary: "Risk-band distribution + dominant band", schema: {}, handle: ({ context }) => admin.security.riskExplorer(context.principal) }),
    defineRoute({ method: "GET", path: "/security/secret-explorer", version: 1, permission: "security:read", summary: "Credentials + rotation status (never exposes secret values)", schema: {}, handle: ({ context }) => admin.security.secretExplorer(context.principal) }),
    defineRoute({ method: "GET", path: "/security/ai-governance-explorer", version: 1, permission: "security:read", summary: "Governed AI identities with budgets/quotas/isolation", schema: {}, handle: ({ context }) => admin.security.aiGovernanceExplorer(context.principal) }),
  ] as readonly RouteDefinition[];
}
