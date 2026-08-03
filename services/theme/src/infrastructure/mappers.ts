import { UniqueEntityId } from "@platform/domain";
import { Theme, type ThemeMode, type ThemeSource, type ThemeStatus } from "../domain/theme";
import { ThemeVersion } from "../domain/theme-version";
import { ThemeVariables, type ThemeVariablesProps } from "../domain/value-objects/theme-variables";

export interface ThemeRow {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly mode: string;
  readonly baseThemeRef: string | null;
  readonly variables: unknown;
  readonly publishedVersion: number | null;
  readonly source: string;
  readonly status: string;
  readonly versions: unknown;
  readonly version: number;
}

interface StoredVersion { readonly id: string; readonly versionNumber: number; readonly variables: Record<string, Record<string, string>>; readonly note: string; readonly createdAt: string }

function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function toVariables(value: unknown): ThemeVariables {
  return ThemeVariables.create((value ?? {}) as Partial<ThemeVariablesProps>);
}

/** Persistence ↔ aggregate mapping for {@link Theme} (with append-only version history). */
export class ThemeMapper {
  static toDomain(row: ThemeRow): Theme {
    const versions = toArray(row.versions).map((raw) => {
      const v = raw as StoredVersion;
      return ThemeVersion.create(UniqueEntityId.from(v.id), v.versionNumber, ThemeVariables.create(v.variables), v.note, new Date(v.createdAt));
    });
    return Theme.reconstitute(
      UniqueEntityId.from(row.id),
      { key: row.key, name: row.name, mode: row.mode as ThemeMode, baseThemeRef: row.baseThemeRef, variables: toVariables(row.variables), publishedVersion: row.publishedVersion, source: row.source as ThemeSource, status: row.status as ThemeStatus, version: row.version },
      { versions },
    );
  }

  static toRow(theme: Theme, tenantId: string) {
    return { id: theme.id.toString(), tenantId, version: 1, key: theme.key, mode: theme.mode, baseThemeRef: theme.baseThemeRef, source: theme.source, ...ThemeMapper.fields(theme) };
  }

  static toUpdate(theme: Theme) {
    return ThemeMapper.fields(theme);
  }

  private static fields(theme: Theme) {
    return {
      name: theme.name,
      variables: theme.variables.toJSON(),
      publishedVersion: theme.publishedVersion,
      status: theme.status,
      versions: theme.versions.map((v) => ({ id: v.id.toString(), versionNumber: v.versionNumber, variables: v.variables.toJSON(), note: v.note, createdAt: v.createdAt.toISOString() })),
    };
  }
}
