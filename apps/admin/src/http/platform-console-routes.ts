import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

/** The v1 platform-staff HTTP surface for the Platform Console (Sprint 5.6): read-only platform-wide KPIs. */
export function platformConsoleRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({ method: "GET", path: "/platform/kpis", version: 1, permission: "platform:kpis", summary: "Platform-wide KPI snapshot (business/infrastructure/health)", schema: {}, handle: ({ context }) => admin.platformConsole.kpis(context.principal) }),
  ] as readonly RouteDefinition[];
}
