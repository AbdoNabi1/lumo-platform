import { Entity, type UniqueEntityId } from "@platform/domain";
import { BlockBody } from "./value-objects/block-body";

interface ContentVersionProps {
  /** 1-based version number. */
  readonly versionNumber: number;
  readonly title: string;
  /** Immutable snapshot of the block body at this version. */
  readonly body: BlockBody;
  readonly localeRef: string | null;
  readonly authorRef: string;
  readonly createdAt: Date;
}

/**
 * An append-only version snapshot of a content block. Never mutated — the version history that powers rollback.
 * Each edit/publish appends a new version; rolling back restores an earlier snapshot as the current one.
 */
export class ContentVersion extends Entity<ContentVersionProps> {
  static create(id: UniqueEntityId, versionNumber: number, title: string, body: BlockBody, localeRef: string | null, authorRef: string, createdAt: Date): ContentVersion {
    return new ContentVersion({ versionNumber, title, body: BlockBody.from({ kind: body.kind, data: body.data }), localeRef, authorRef, createdAt }, id);
  }

  get versionNumber(): number { return this.props.versionNumber; }
  get title(): string { return this.props.title; }
  get body(): BlockBody { return this.props.body; }
  get localeRef(): string | null { return this.props.localeRef; }
  get authorRef(): string { return this.props.authorRef; }
  get createdAt(): Date { return this.props.createdAt; }
}
