import { UniqueEntityId } from "@platform/domain";
import type { Result } from "@platform/types";
import { UnexpectedError } from "@platform/utils";
import { ContentBlock, type ContentSource } from "../domain/content-block";
import { ContentVersion } from "../domain/content-version";
import { BlockBody, type ContentBlockKind } from "../domain/value-objects/block-body";
import { ContentStatus, type ContentStatusValue } from "../domain/value-objects/content-status";

export interface ContentBlockRow {
  readonly id: string;
  readonly key: string;
  readonly kind: string;
  readonly title: string;
  readonly data: unknown;
  readonly localeRef: string | null;
  readonly status: string;
  readonly scheduledAt: Date | null;
  readonly publishedVersion: number | null;
  readonly source: string;
  readonly metadata: unknown;
  readonly versions: unknown;
  readonly version: number;
}

interface StoredVersion { readonly id: string; readonly versionNumber: number; readonly title: string; readonly kind: ContentBlockKind; readonly data: Readonly<Record<string, string>>; readonly localeRef: string | null; readonly authorRef: string; readonly createdAt: string }

function must<T>(result: Result<T, { message: string }>, what: string): T {
  if (!result.ok) throw new UnexpectedError(`Corrupt content row: invalid ${what} (${result.error.message})`);
  return result.value;
}

function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function toRecord(value: unknown): Readonly<Record<string, string>> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, string>) : {};
}

/** Persistence ↔ aggregate mapping for {@link ContentBlock} (with append-only version history). */
export class ContentBlockMapper {
  static toDomain(row: ContentBlockRow): ContentBlock {
    const body = must(BlockBody.create(row.kind as ContentBlockKind, toRecord(row.data)), "body");
    const versions = toArray(row.versions).map((raw) => {
      const v = raw as StoredVersion;
      return ContentVersion.create(UniqueEntityId.from(v.id), v.versionNumber, v.title, must(BlockBody.create(v.kind, v.data), "version body"), v.localeRef, v.authorRef, new Date(v.createdAt));
    });
    return ContentBlock.reconstitute(
      UniqueEntityId.from(row.id),
      { key: row.key, title: row.title, body, localeRef: row.localeRef, status: ContentStatus.from(row.status as ContentStatusValue), scheduledAt: row.scheduledAt, publishedVersion: row.publishedVersion, source: row.source as ContentSource, metadata: toRecord(row.metadata), version: row.version },
      { versions },
    );
  }

  static toRow(block: ContentBlock, tenantId: string) {
    return { id: block.id.toString(), tenantId, version: 1, key: block.key, source: block.source, ...ContentBlockMapper.fields(block) };
  }

  static toUpdate(block: ContentBlock) {
    return ContentBlockMapper.fields(block);
  }

  private static fields(block: ContentBlock) {
    return {
      kind: block.body.kind,
      title: block.title,
      data: { ...block.body.data },
      localeRef: block.localeRef,
      status: block.status.value,
      scheduledAt: block.scheduledAt,
      publishedVersion: block.publishedVersion,
      metadata: { ...block.metadata },
      versions: block.versions.map((v) => ({ id: v.id.toString(), versionNumber: v.versionNumber, title: v.title, kind: v.body.kind, data: { ...v.body.data }, localeRef: v.localeRef, authorRef: v.authorRef, createdAt: v.createdAt.toISOString() })),
    };
  }
}
