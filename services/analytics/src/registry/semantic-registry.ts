import { err, ok, type Result } from "@platform/types";
import { ConflictError, type DomainError } from "@platform/utils";
import type { Metric } from "../domain/metric";
import type { DimensionDefinition } from "../domain/dimension";
import type { ReadModelDescriptor } from "../domain/read-model";

/**
 * Governed catalog of metric definitions — the semantic layer's **single source of truth** for metrics
 * (D-064). Canonical id is unique (a metric means one thing); re-registering an id requires a strictly
 * increasing `version` (governed change), and prior versions are retained so historical reports remain
 * reproducible. Latest-wins on read.
 */
export class MetricCatalog {
  private readonly latest = new Map<string, Metric>();
  private readonly history = new Map<string, Metric[]>();

  register(metric: Metric): Result<void, DomainError> {
    const current = this.latest.get(metric.id);
    if (current !== undefined && metric.version <= current.version) {
      return err(
        new ConflictError(`Metric "${metric.id}" version ${metric.version} must exceed current ${current.version}`),
      );
    }
    this.latest.set(metric.id, metric);
    const versions = this.history.get(metric.id) ?? [];
    versions.push(metric);
    this.history.set(metric.id, versions);
    return ok(undefined);
  }

  get(id: string): Metric | null {
    return this.latest.get(id) ?? null;
  }

  getVersion(id: string, version: number): Metric | null {
    return this.history.get(id)?.find((m) => m.version === version) ?? null;
  }

  has(id: string): boolean {
    return this.latest.has(id);
  }

  list(): readonly Metric[] {
    return [...this.latest.values()];
  }
}

/** Governed catalog of dimension definitions (same versioning + uniqueness rules as {@link MetricCatalog}). */
export class DimensionCatalog {
  private readonly latest = new Map<string, DimensionDefinition>();
  private readonly history = new Map<string, DimensionDefinition[]>();

  register(dimension: DimensionDefinition): Result<void, DomainError> {
    const current = this.latest.get(dimension.id);
    if (current !== undefined && dimension.version <= current.version) {
      return err(
        new ConflictError(`Dimension "${dimension.id}" version ${dimension.version} must exceed current ${current.version}`),
      );
    }
    this.latest.set(dimension.id, dimension);
    const versions = this.history.get(dimension.id) ?? [];
    versions.push(dimension);
    this.history.set(dimension.id, versions);
    return ok(undefined);
  }

  get(id: string): DimensionDefinition | null {
    return this.latest.get(id) ?? null;
  }

  has(id: string): boolean {
    return this.latest.has(id);
  }

  list(): readonly DimensionDefinition[] {
    return [...this.latest.values()];
  }
}

/** Registry of the read models Analytics may query (their queryable measures + dimensions). */
export class ReadModelRegistry {
  private readonly models = new Map<string, ReadModelDescriptor>();

  register(descriptor: ReadModelDescriptor): Result<void, DomainError> {
    this.models.set(descriptor.name, descriptor);
    return ok(undefined);
  }

  get(name: string): ReadModelDescriptor | null {
    return this.models.get(name) ?? null;
  }

  has(name: string): boolean {
    return this.models.has(name);
  }

  list(): readonly ReadModelDescriptor[] {
    return [...this.models.values()];
  }
}

/**
 * The **semantic registry** — the composition of the metric, dimension and read-model catalogs that IS
 * the semantic layer. One instance is the platform's governed source of truth; every resolver, planner
 * and query reads through it, so a metric/dimension is defined exactly once (no duplicated calc).
 */
export class SemanticRegistry {
  readonly metrics = new MetricCatalog();
  readonly dimensions = new DimensionCatalog();
  readonly readModels = new ReadModelRegistry();
}
