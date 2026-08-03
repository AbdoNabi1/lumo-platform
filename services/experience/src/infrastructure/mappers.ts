import { UniqueEntityId } from "@platform/domain";
import { Experience, type ExperienceSource } from "../domain/experience";
import { ExperienceVersion } from "../domain/experience-version";
import { Canvas, type CanvasShape } from "../domain/value-objects/canvas";
import { ExperienceStatus, type ExperienceStatusValue } from "../domain/value-objects/experience-status";

// Named interfaces do not satisfy Prisma's `InputJsonValue` (no index signature); this structural type does.
// (No bare `null` — a non-nullable JSONB column rejects it; nested runtime nulls are laundered by the cast below.)
type JsonWritable = string | number | boolean | { [key: string]: JsonWritable } | JsonWritable[];

export interface ExperienceRow {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly experienceType: string;
  readonly themeRef: string | null;
  readonly canvas: unknown;
  readonly status: string;
  readonly scheduledAt: Date | null;
  readonly publishedVersion: number | null;
  readonly source: string;
  readonly metadata: unknown;
  readonly versions: unknown;
  readonly version: number;
}

interface StoredVersion { readonly id: string; readonly versionNumber: number; readonly canvas: CanvasShape; readonly note: string; readonly authorRef: string; readonly createdAt: string }

function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function toRecord(value: unknown): Readonly<Record<string, string>> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, string>) : {};
}

function toCanvas(value: unknown): Canvas {
  return Canvas.from((value ?? { sections: [], breakpoints: {} }) as CanvasShape);
}

/** Serialises a canvas to a structurally JSON-writable value (Prisma InputJsonValue-safe). */
function serializeCanvas(canvas: Canvas): JsonWritable {
  return canvas.toJSON() as unknown as JsonWritable;
}

/** Persistence ↔ aggregate mapping for {@link Experience} (with append-only version history). */
export class ExperienceMapper {
  static toDomain(row: ExperienceRow): Experience {
    const versions = toArray(row.versions).map((raw) => {
      const v = raw as StoredVersion;
      return ExperienceVersion.create(UniqueEntityId.from(v.id), v.versionNumber, toCanvas(v.canvas), v.note, v.authorRef, new Date(v.createdAt));
    });
    return Experience.reconstitute(
      UniqueEntityId.from(row.id),
      { key: row.key, name: row.name, experienceType: row.experienceType, themeRef: row.themeRef, canvas: toCanvas(row.canvas), status: ExperienceStatus.from(row.status as ExperienceStatusValue), scheduledAt: row.scheduledAt, publishedVersion: row.publishedVersion, source: row.source as ExperienceSource, metadata: toRecord(row.metadata), version: row.version },
      { versions },
    );
  }

  static toRow(experience: Experience, tenantId: string) {
    return { id: experience.id.toString(), tenantId, version: 1, key: experience.key, experienceType: experience.experienceType, themeRef: experience.themeRef, source: experience.source, ...ExperienceMapper.fields(experience) };
  }

  static toUpdate(experience: Experience) {
    return ExperienceMapper.fields(experience);
  }

  private static fields(experience: Experience) {
    const versions: JsonWritable = experience.versions.map((v) => ({ id: v.id.toString(), versionNumber: v.versionNumber, canvas: serializeCanvas(v.canvas), note: v.note, authorRef: v.authorRef, createdAt: v.createdAt.toISOString() }));
    return {
      name: experience.name,
      canvas: serializeCanvas(experience.canvas),
      status: experience.status.value,
      scheduledAt: experience.scheduledAt,
      publishedVersion: experience.publishedVersion,
      metadata: { ...experience.metadata } as JsonWritable,
      versions,
    };
  }
}
