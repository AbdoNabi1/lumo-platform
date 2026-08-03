import { PlatformConsoleController } from "./interfaces/platform-console.controller";
import { PlatformConsoleProjection } from "./read-model/projection";
import { PlatformKpis } from "./read-model/platform-kpis";

export interface WiredPlatformConsole {
  readonly console: PlatformConsoleController;
  /** The live read model (exposed for the runtime consumer to project events onto). */
  readonly kpis: PlatformKpis;
  readonly projection: PlatformConsoleProjection;
}

/**
 * Composition root for the Platform Console. A **read-model only** — no aggregates, no outbox, no business logic.
 * The runtime's event consumer projects Tenancy/Licensing/Usage/System events onto the read model; the admin
 * transport exposes the KPI query to Lumo staff (ADR-0018 addendum-2 §J).
 */
export function wirePlatformConsole(): WiredPlatformConsole {
  const kpis = new PlatformKpis();
  const projection = new PlatformConsoleProjection(kpis);
  return { console: new PlatformConsoleController({ kpis, projection }), kpis, projection };
}
