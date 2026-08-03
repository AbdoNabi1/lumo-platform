import type { PlatformConsoleProjection, ProjectedEvent } from "../read-model/projection";
import type { PlatformKpis } from "../read-model/platform-kpis";

export interface ControllerResponse {
  readonly status: number;
  readonly body: unknown;
}

export interface PlatformConsoleControllerDeps {
  readonly kpis: PlatformKpis;
  readonly projection: PlatformConsoleProjection;
}

/**
 * Framework-agnostic boundary for the Platform Console (Lumo-internal). Read-only KPI queries plus a consumer
 * entrypoint that projects integration events onto the read model. Owns no business logic (ADR-0018 addendum-2 §J).
 */
export class PlatformConsoleController {
  private readonly deps: PlatformConsoleControllerDeps;

  constructor(deps: PlatformConsoleControllerDeps) {
    this.deps = deps;
  }

  /** Platform-wide KPI snapshot (business / infrastructure / health). */
  async kpis(): Promise<ControllerResponse> {
    return { status: 200, body: this.deps.kpis.snapshot() };
  }

  /** Consumer entrypoint — projects a single integration event onto the read model. */
  async project(event: ProjectedEvent): Promise<ControllerResponse> {
    this.deps.projection.project(event);
    return { status: 202, body: { projected: event.type } };
  }
}
