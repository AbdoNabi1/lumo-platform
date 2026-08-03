import { UniqueEntityId } from "@platform/domain";
import type { Result } from "@platform/types";
import { UnexpectedError } from "@platform/utils";
import { FeatureFlag } from "../domain/feature-flag";
import { FlagChange, type FlagChangeKind } from "../domain/flag-change";
import { FeatureEnvironment } from "../domain/value-objects/feature-environment";
import { FeatureRule, type FeatureRuleKind } from "../domain/value-objects/feature-rule";
import { FlagStatus, type FlagStatusValue } from "../domain/value-objects/flag-status";

export interface FeatureFlagRow {
  readonly id: string;
  readonly key: string;
  readonly description: string;
  readonly status: string;
  readonly environments: unknown;
  readonly rules: unknown;
  readonly changes: unknown;
  readonly version: number;
}

interface StoredEnv { readonly name: string; readonly enabled: boolean; readonly rolloutPercentage: number }
interface StoredRule { readonly kind: string; readonly attribute?: string; readonly values: readonly string[]; readonly enabled: boolean }
interface StoredChange { readonly id: string; readonly kind: string; readonly detail: string; readonly actorRef: string; readonly occurredAt: string }

function must<T>(result: Result<T, { message: string }>, what: string): T {
  if (!result.ok) throw new UnexpectedError(`Corrupt feature flag row: invalid ${what} (${result.error.message})`);
  return result.value;
}

function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Persistence ↔ aggregate mapping for {@link FeatureFlag}. Mapping only — no I/O. */
export class FeatureFlagMapper {
  static toDomain(row: FeatureFlagRow): FeatureFlag {
    const environments = toArray(row.environments).map((raw) => {
      const e = raw as StoredEnv;
      return must(FeatureEnvironment.create(e.name, e.enabled, e.rolloutPercentage), "environment");
    });
    const rules = toArray(row.rules).map((raw) => {
      const r = raw as StoredRule;
      return must(FeatureRule.create(r.kind as FeatureRuleKind, r.values, r.enabled, r.attribute), "rule");
    });
    const changes = toArray(row.changes).map((raw) => {
      const c = raw as StoredChange;
      return FlagChange.create(UniqueEntityId.from(c.id), c.kind as FlagChangeKind, c.detail, c.actorRef, new Date(c.occurredAt));
    });
    return FeatureFlag.reconstitute(
      UniqueEntityId.from(row.id),
      { key: row.key, description: row.description, status: FlagStatus.from(row.status as FlagStatusValue), version: row.version },
      { environments, rules, changes },
    );
  }

  static toRow(flag: FeatureFlag, tenantId: string) {
    return { id: flag.id.toString(), tenantId, version: 1, key: flag.key, ...FeatureFlagMapper.fields(flag) };
  }

  static toUpdate(flag: FeatureFlag) {
    return FeatureFlagMapper.fields(flag);
  }

  private static fields(flag: FeatureFlag) {
    return {
      description: flag.description,
      status: flag.status.value,
      environments: flag.environments.map((e) => ({ name: e.name, enabled: e.enabled, rolloutPercentage: e.rolloutPercentage })),
      rules: flag.rules.map((r) => ({ kind: r.kind, ...(r.attribute !== undefined ? { attribute: r.attribute } : {}), values: [...r.values], enabled: r.enabled })),
      changes: flag.changes.map((c) => ({ id: c.id.toString(), kind: c.kind, detail: c.detail, actorRef: c.actorRef, occurredAt: c.occurredAt.toISOString() })),
    };
  }
}
