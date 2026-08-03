import { logger } from "@platform/utils";
import type { RuntimeCore } from "./composition";
import type { BootedRuntime } from "./module";

export interface RuntimeDiagnostics {
  readonly node: string;
  readonly appEnv: string;
  readonly pid: number;
  readonly tenant: string;
  readonly modules: ReturnType<BootedRuntime["diagnostics"]>;
}

/**
 * Startup diagnostics (Phase 4, component 8) — a structured, offline-safe snapshot of what booted
 * (runtime + configuration + module + version status). Logged once after a successful boot; it makes
 * no network/infra call, so it never blocks or fails startup. Dependency *health* is served separately
 * by the health/readiness endpoints (which do probe infrastructure).
 */
export function reportStartupDiagnostics(core: RuntimeCore, booted: BootedRuntime): RuntimeDiagnostics {
  const diagnostics: RuntimeDiagnostics = {
    node: process.version,
    appEnv: core.config.APP_ENV,
    pid: process.pid,
    tenant: core.config.TENANT_DEFAULT_ID,
    modules: booted.diagnostics(),
  };
  logger.info("runtime startup diagnostics", {
    node: diagnostics.node,
    appEnv: diagnostics.appEnv,
    modules: diagnostics.modules.map((m) => `${m.name}@${m.version} (${m.status})`).join(", "),
  });
  return diagnostics;
}
