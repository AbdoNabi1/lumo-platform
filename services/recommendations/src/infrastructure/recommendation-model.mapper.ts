import { UniqueEntityId } from "@platform/domain";
import type { Result } from "@platform/types";
import { UnexpectedError } from "@platform/utils";
import { RecommendationModel } from "../domain/recommendation-model";
import { ModelStatus, type ModelStatusValue } from "../domain/value-objects/model-status";
import { RecommendationSet, RecommendedItem } from "../domain/value-objects/recommendation-set";
import { RecommendationStrategy, type StrategyKind } from "../domain/value-objects/recommendation-strategy";

export interface RecommendationModelRow {
  readonly id: string;
  readonly modelKey: string;
  readonly strategy: string;
  readonly status: string;
  readonly sets: unknown;
  readonly version: number;
}

interface StoredItem { readonly productRef: string; readonly score: number }
interface StoredSet { readonly anchorRef: string; readonly items: readonly StoredItem[]; readonly generatedAt: string }

function must<T>(result: Result<T, { message: string }>, what: string): T {
  if (!result.ok) throw new UnexpectedError(`Corrupt recommendation model row: invalid ${what} (${result.error.message})`);
  return result.value;
}

function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Persistence ↔ aggregate mapping for {@link RecommendationModel}. Mapping only — no I/O. */
export class RecommendationModelMapper {
  static toDomain(row: RecommendationModelRow): RecommendationModel {
    const sets = toArray(row.sets).map((raw) => {
      const s = raw as StoredSet;
      const items = s.items.map((i) => must(RecommendedItem.create(i.productRef, i.score), "item"));
      return RecommendationSet.from({ anchorRef: s.anchorRef, items, generatedAt: new Date(s.generatedAt) });
    });
    return RecommendationModel.reconstitute(
      UniqueEntityId.from(row.id),
      { modelKey: row.modelKey, strategy: RecommendationStrategy.from(row.strategy as StrategyKind), status: ModelStatus.from(row.status as ModelStatusValue), version: row.version },
      { sets },
    );
  }

  static toRow(model: RecommendationModel, tenantId: string) {
    return { id: model.id.toString(), tenantId, version: 1, modelKey: model.modelKey, strategy: model.strategy.kind, ...RecommendationModelMapper.fields(model) };
  }

  static toUpdate(model: RecommendationModel) {
    return RecommendationModelMapper.fields(model);
  }

  private static fields(model: RecommendationModel) {
    return {
      status: model.status.value,
      sets: model.sets.map((s) => ({ anchorRef: s.anchorRef, items: s.items.map((i) => ({ productRef: i.productRef, score: i.score })), generatedAt: s.generatedAt.toISOString() })),
    };
  }
}
