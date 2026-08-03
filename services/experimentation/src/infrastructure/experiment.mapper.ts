import { UniqueEntityId } from "@platform/domain";
import type { Result } from "@platform/types";
import { UnexpectedError } from "@platform/utils";
import { Experiment, type ExperimentType } from "../domain/experiment";
import { ExperimentResult } from "../domain/experiment-result";
import { ExperimentStatus, type ExperimentStatusValue } from "../domain/value-objects/experiment-status";
import { ExperimentAudience, Variant } from "../domain/value-objects/variant";

export interface ExperimentRow {
  readonly id: string;
  readonly key: string;
  readonly type: string;
  readonly goalRef: string;
  readonly featureFlagRef: string | null;
  readonly variants: unknown;
  readonly audience: unknown;
  readonly status: string;
  readonly winnerVariant: string | null;
  readonly results: unknown;
  readonly version: number;
}

interface StoredVariant { readonly key: string; readonly allocation: number; readonly isControl: boolean }
interface StoredAudience { readonly segments: readonly string[]; readonly trafficPercentage: number }
interface StoredResult { readonly id: string; readonly variantKey: string; readonly exposures: number; readonly conversions: number; readonly recordedAt: string }

function must<T>(result: Result<T, { message: string }>, what: string): T {
  if (!result.ok) throw new UnexpectedError(`Corrupt experiment row: invalid ${what} (${result.error.message})`);
  return result.value;
}

function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Persistence ↔ aggregate mapping for {@link Experiment}. Mapping only — no I/O. */
export class ExperimentMapper {
  static toDomain(row: ExperimentRow): Experiment {
    const variants = toArray(row.variants).map((raw) => {
      const v = raw as StoredVariant;
      return must(Variant.create(v.key, v.allocation, v.isControl), "variant");
    });
    const results = toArray(row.results).map((raw) => {
      const r = raw as StoredResult;
      return ExperimentResult.create(UniqueEntityId.from(r.id), r.variantKey, r.exposures, r.conversions, new Date(r.recordedAt));
    });
    const audience = row.audience !== null && typeof row.audience === "object" && "trafficPercentage" in row.audience ? (row.audience as StoredAudience) : { segments: [], trafficPercentage: 100 };
    return Experiment.reconstitute(
      UniqueEntityId.from(row.id),
      { key: row.key, type: row.type as ExperimentType, variants, audience: ExperimentAudience.from({ segments: audience.segments ?? [], trafficPercentage: audience.trafficPercentage }), goalRef: row.goalRef, featureFlagRef: row.featureFlagRef, status: ExperimentStatus.from(row.status as ExperimentStatusValue), winnerVariant: row.winnerVariant, version: row.version },
      { results },
    );
  }

  static toRow(experiment: Experiment, tenantId: string) {
    return { id: experiment.id.toString(), tenantId, version: 1, key: experiment.key, ...ExperimentMapper.fields(experiment) };
  }

  static toUpdate(experiment: Experiment) {
    return ExperimentMapper.fields(experiment);
  }

  private static fields(experiment: Experiment) {
    return {
      type: experiment.type,
      goalRef: experiment.goalRef,
      featureFlagRef: experiment.featureFlagRef,
      variants: experiment.variants.map((v) => ({ key: v.key, allocation: v.allocation, isControl: v.isControl })),
      audience: { segments: [...experiment.audience.segments], trafficPercentage: experiment.audience.trafficPercentage },
      status: experiment.status.value,
      winnerVariant: experiment.winnerVariant,
      results: experiment.results.map((r) => ({ id: r.id.toString(), variantKey: r.variantKey, exposures: r.exposures, conversions: r.conversions, recordedAt: r.recordedAt.toISOString() })),
    };
  }
}
