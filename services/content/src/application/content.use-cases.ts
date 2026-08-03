import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, BusinessRuleError, NotFoundError, ValidationError } from "@platform/utils";
import { ContentBlock, type ContentSource } from "../domain/content-block";
import type { ContentBlockRepository } from "../domain/repositories";
import { BlockBody, type ContentBlockKind } from "../domain/value-objects/block-body";

export interface ContentDeps {
  readonly blocks: ContentBlockRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface ContentBlockOutput {
  readonly key: string;
  readonly kind: string;
  readonly status: string;
  readonly version: number;
  readonly publishedVersion?: number;
  readonly localeRef?: string;
}

function present(block: ContentBlock): ContentBlockOutput {
  return {
    key: block.key,
    kind: block.body.kind,
    status: block.status.value,
    version: block.currentVersionNumber,
    ...(block.publishedVersion !== null ? { publishedVersion: block.publishedVersion } : {}),
    ...(block.localeRef !== null ? { localeRef: block.localeRef } : {}),
  };
}

export interface CreateContentBlockInput {
  readonly key: string;
  readonly kind: ContentBlockKind;
  readonly title: string;
  readonly data?: Readonly<Record<string, string>>;
  readonly localeRef?: string;
  readonly source?: ContentSource;
  readonly metadata?: Readonly<Record<string, string>>;
  readonly authorRef?: string;
}

/** Creates a reusable content block (draft, version 1; idempotent per key). */
export class CreateContentBlock implements UseCase<CreateContentBlockInput, ContentBlockOutput, DomainError> {
  constructor(private readonly deps: ContentDeps) {}
  async execute(input: CreateContentBlockInput): Promise<Result<ContentBlockOutput, DomainError>> {
    const body = BlockBody.create(input.kind, input.data ?? {});
    if (!body.ok) return err(body.error);
    return this.deps.unitOfWork.run<Result<ContentBlockOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.blocks.findByKey(input.key, tx);
      if (existing !== null) return ok(present(existing));
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let block: ContentBlock;
      try {
        block = ContentBlock.create(
          id,
          { key: input.key, title: input.title, body: body.value, ...(input.localeRef !== undefined ? { localeRef: input.localeRef } : {}), ...(input.source !== undefined ? { source: input.source } : {}), ...(input.metadata !== undefined ? { metadata: input.metadata } : {}), ...(input.authorRef !== undefined ? { authorRef: input.authorRef } : {}) },
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.blocks.save(block, tx);
      return ok(present(block));
    });
  }
}

async function withBlock(deps: ContentDeps, key: string, apply: (b: ContentBlock) => void): Promise<Result<ContentBlockOutput, DomainError>> {
  return deps.unitOfWork.run<Result<ContentBlockOutput, DomainError>>(async (tx) => {
    const block = await deps.blocks.findByKey(key, tx);
    if (block === null) return err(new NotFoundError("Content block not found"));
    try {
      apply(block);
    } catch (error) {
      if (isDomainError(error)) return err(error);
      throw error;
    }
    await deps.blocks.save(block, tx);
    return ok(present(block));
  });
}

export interface EditContentBlockInput {
  readonly key: string;
  readonly kind: ContentBlockKind;
  readonly title: string;
  readonly data?: Readonly<Record<string, string>>;
  readonly authorRef?: string;
}

/** Edits a block's working copy and appends a new version. */
export class EditContentBlock implements UseCase<EditContentBlockInput, ContentBlockOutput, DomainError> {
  constructor(private readonly deps: ContentDeps) {}
  async execute(input: EditContentBlockInput): Promise<Result<ContentBlockOutput, DomainError>> {
    const body = BlockBody.create(input.kind, input.data ?? {});
    if (!body.ok) return err(body.error);
    return withBlock(this.deps, input.key, (b) => b.edit(input.title, body.value, input.authorRef ?? "system", this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface AdvanceContentBlockInput {
  readonly key: string;
  readonly to: "review" | "draft" | "published" | "archived";
}

/** Advances the block lifecycle (submit / back to draft / publish / archive). Publish is idempotent + replay-safe. */
export class AdvanceContentBlock implements UseCase<AdvanceContentBlockInput, ContentBlockOutput, DomainError> {
  constructor(private readonly deps: ContentDeps) {}
  async execute(input: AdvanceContentBlockInput): Promise<Result<ContentBlockOutput, DomainError>> {
    return withBlock(this.deps, input.key, (b) => {
      const eventId = this.deps.idGenerator.generate();
      const now = this.deps.clock.now();
      if (input.to === "review") b.submitForReview(eventId, now);
      else if (input.to === "draft") b.backToDraft(eventId, now);
      else if (input.to === "published") b.publish(eventId, now);
      else if (input.to === "archived") b.archive(eventId, now);
      else throw new BusinessRuleError(`"${input.to as string}" is not a permitted content-block transition`);
    });
  }
}

export interface ScheduleContentBlockInput {
  readonly key: string;
  readonly publishAt: string;
}

/** Schedules a block to publish at a future time. */
export class ScheduleContentBlock implements UseCase<ScheduleContentBlockInput, ContentBlockOutput, DomainError> {
  constructor(private readonly deps: ContentDeps) {}
  async execute(input: ScheduleContentBlockInput): Promise<Result<ContentBlockOutput, DomainError>> {
    const publishAt = new Date(input.publishAt);
    if (Number.isNaN(publishAt.getTime())) return err(new ValidationError("Invalid schedule", [{ field: "publishAt", message: "must be an ISO date" }]));
    return withBlock(this.deps, input.key, (b) => b.schedule(publishAt, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface LocalizeContentBlockInput {
  readonly key: string;
  readonly localeRef: string;
}

/** Binds a block to a locale (references the Localization context). */
export class LocalizeContentBlock implements UseCase<LocalizeContentBlockInput, ContentBlockOutput, DomainError> {
  constructor(private readonly deps: ContentDeps) {}
  async execute(input: LocalizeContentBlockInput): Promise<Result<ContentBlockOutput, DomainError>> {
    return withBlock(this.deps, input.key, (b) => b.localize(input.localeRef, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface RollbackContentBlockInput {
  readonly key: string;
  readonly versionNumber: number;
  readonly authorRef?: string;
}

/** Rolls a block back to an earlier version (restored as a new current version). */
export class RollbackContentBlock implements UseCase<RollbackContentBlockInput, ContentBlockOutput, DomainError> {
  constructor(private readonly deps: ContentDeps) {}
  async execute(input: RollbackContentBlockInput): Promise<Result<ContentBlockOutput, DomainError>> {
    return withBlock(this.deps, input.key, (b) => b.rollback(input.versionNumber, input.authorRef ?? "system", this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}
