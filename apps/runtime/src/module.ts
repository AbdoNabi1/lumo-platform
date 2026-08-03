import type { HealthCheck } from "@platform/health";
import { logger } from "@platform/utils";
import type { RuntimeCore } from "./composition";

/**
 * Module Runtime + boot verification (Phase 4, components 9–10). A **RuntimeModule** is a bounded
 * context's runtime face: it validates its prerequisites, starts (wiring its slice from the shared
 * {@link RuntimeCore}), contributes health checks, and stops cleanly. The {@link PlatformRuntime}
 * orders modules by declared dependencies, runs a **fail-closed verification pass over ALL modules
 * before starting ANY** ("no runtime starts if mandatory validation fails"), then starts them in order
 * with rollback on failure. Additive over the existing composition root — it introduces no new
 * infrastructure, only a lifecycle around what the composition already wires (no service locator; every
 * dependency arrives through `core`).
 */
export interface ModuleContext {
  readonly core: RuntimeCore;
}

export interface ModuleHandle {
  stop?(): Promise<void> | void;
}

export interface RuntimeModule {
  readonly name: string;
  readonly version?: string;
  /** Other module names that must start before this one (validated as a DAG; cycles fail boot). */
  readonly dependsOn?: readonly string[];
  /** Fail-closed prerequisite check. Throws/rejects ⇒ boot aborts before anything starts. */
  validate?(ctx: ModuleContext): Promise<void> | void;
  /** Wire + start the module's runtime slice; the returned handle is disposed on shutdown. */
  start?(ctx: ModuleContext): Promise<ModuleHandle | void> | ModuleHandle | void;
  /** Health checks this module contributes (registered before start). */
  health?(ctx: ModuleContext): readonly HealthCheck[];
}

export interface ModuleDiagnostic {
  readonly name: string;
  readonly version: string;
  readonly dependsOn: readonly string[];
  readonly status: "validated" | "started" | "stopped" | "failed";
}

/** A running platform: exposes graceful stop (reverse start order) + module diagnostics. */
export class BootedRuntime {
  constructor(
    private readonly started: { readonly name: string; readonly handle: ModuleHandle }[],
    private readonly modules: readonly RuntimeModule[],
  ) {}

  diagnostics(): readonly ModuleDiagnostic[] {
    const startedNames = new Set(this.started.map((s) => s.name));
    return this.modules.map((m) => ({
      name: m.name,
      version: m.version ?? "0.0.0",
      dependsOn: [...(m.dependsOn ?? [])],
      status: startedNames.has(m.name) ? "started" : "stopped",
    }));
  }

  /** Stops every started module in **reverse** order; a failing stop is isolated, never fatal. */
  async stop(): Promise<void> {
    for (const s of [...this.started].reverse()) {
      try {
        await s.handle.stop?.();
        logger.info("module stopped", { module: s.name });
      } catch (error) {
        logger.error("module stop failed", { module: s.name, error: String(error) });
      }
    }
  }
}

export class PlatformRuntime {
  private readonly modules = new Map<string, RuntimeModule>();

  register(module: RuntimeModule): this {
    if (this.modules.has(module.name)) {
      throw new Error(`Duplicate runtime module "${module.name}"`);
    }
    this.modules.set(module.name, module);
    return this;
  }

  /** Topological order by `dependsOn`; throws on a missing dependency or a cycle (boot verification). */
  private ordered(): RuntimeModule[] {
    const order: RuntimeModule[] = [];
    const done = new Set<string>();
    const inStack = new Set<string>();
    const visit = (name: string, path: readonly string[]): void => {
      if (done.has(name)) return;
      if (inStack.has(name)) throw new Error(`Cyclic module dependency: ${[...path, name].join(" -> ")}`);
      const module = this.modules.get(name);
      if (module === undefined) throw new Error(`Module "${name}" depends on unknown module (from ${path.join(" -> ")})`);
      inStack.add(name);
      for (const dep of module.dependsOn ?? []) visit(dep, [...path, name]);
      inStack.delete(name);
      done.add(name);
      order.push(module);
    };
    for (const name of this.modules.keys()) visit(name, []);
    return order;
  }

  /**
   * Verify (all modules, fail-closed) → register health → start (in order, rollback on failure).
   * Returns the {@link BootedRuntime}. Throws if verification or a start fails — the process must not
   * come up in a partially-wired state.
   */
  async boot(core: RuntimeCore): Promise<BootedRuntime> {
    const ordered = this.ordered();
    const ctx: ModuleContext = { core };

    // Phase 1 — verification: run EVERY validate(); collect all failures; start nothing if any failed.
    const failures: string[] = [];
    for (const module of ordered) {
      try {
        await module.validate?.(ctx);
      } catch (error) {
        failures.push(`${module.name}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (failures.length > 0) {
      throw new Error(`Runtime verification failed — no module started:\n  - ${failures.join("\n  - ")}`);
    }

    // Health checks are registered before start so readiness reflects the full graph.
    for (const module of ordered) {
      for (const check of module.health?.(ctx) ?? []) core.health.register(check);
    }

    // Phase 2 — start in dependency order; on failure, roll back everything already started.
    const started: { name: string; handle: ModuleHandle }[] = [];
    for (const module of ordered) {
      try {
        const handle = (await module.start?.(ctx)) ?? {};
        started.push({ name: module.name, handle });
        logger.info("module started", { module: module.name, version: module.version ?? "0.0.0" });
      } catch (error) {
        for (const s of [...started].reverse()) await s.handle.stop?.();
        throw new Error(`Module "${module.name}" failed to start: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return new BootedRuntime(started, ordered);
  }
}
