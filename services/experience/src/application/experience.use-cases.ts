import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, BusinessRuleError, NotFoundError, ValidationError } from "@platform/utils";
import { Experience, type ExperienceSource } from "../domain/experience";
import type { ExperienceRepository } from "../domain/repositories";
import { Canvas, type CanvasShape } from "../domain/value-objects/canvas";

export interface ExperienceDeps {
  readonly experiences: ExperienceRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface ExperienceOutput {
  readonly key: string;
  readonly experienceType: string;
  readonly status: string;
  readonly version: number;
  readonly instanceCount: number;
  readonly publishedVersion?: number;
}

function present(experience: Experience): ExperienceOutput {
  return {
    key: experience.key,
    experienceType: experience.experienceType,
    status: experience.status.value,
    version: experience.currentVersionNumber,
    instanceCount: experience.canvas.instanceCount,
    ...(experience.publishedVersion !== null ? { publishedVersion: experience.publishedVersion } : {}),
  };
}

export interface CreateExperienceInput {
  readonly key: string;
  readonly name: string;
  readonly experienceType: string;
  readonly themeRef?: string;
  readonly canvas?: CanvasShape;
  readonly source?: ExperienceSource;
  readonly metadata?: Readonly<Record<string, string>>;
  readonly authorRef?: string;
}

/** Creates an experience (draft, version 1; idempotent per key). */
export class CreateExperience implements UseCase<CreateExperienceInput, ExperienceOutput, DomainError> {
  constructor(private readonly deps: ExperienceDeps) {}
  async execute(input: CreateExperienceInput): Promise<Result<ExperienceOutput, DomainError>> {
    let canvas: Canvas | undefined;
    if (input.canvas !== undefined) {
      const built = Canvas.create(input.canvas);
      if (!built.ok) return err(built.error);
      canvas = built.value;
    }
    return this.deps.unitOfWork.run<Result<ExperienceOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.experiences.findByKey(input.key, tx);
      if (existing !== null) return ok(present(existing));
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let experience: Experience;
      try {
        experience = Experience.create(id, { key: input.key, name: input.name, experienceType: input.experienceType, ...(canvas !== undefined ? { canvas } : {}), ...(input.themeRef !== undefined ? { themeRef: input.themeRef } : {}), ...(input.source !== undefined ? { source: input.source } : {}), ...(input.metadata !== undefined ? { metadata: input.metadata } : {}), ...(input.authorRef !== undefined ? { authorRef: input.authorRef } : {}) }, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.experiences.save(experience, tx);
      return ok(present(experience));
    });
  }
}

async function withExperience(deps: ExperienceDeps, key: string, apply: (e: Experience) => void): Promise<Result<ExperienceOutput, DomainError>> {
  return deps.unitOfWork.run<Result<ExperienceOutput, DomainError>>(async (tx) => {
    const experience = await deps.experiences.findByKey(key, tx);
    if (experience === null) return err(new NotFoundError("Experience not found"));
    try {
      apply(experience);
    } catch (error) {
      if (isDomainError(error)) return err(error);
      throw error;
    }
    await deps.experiences.save(experience, tx);
    return ok(present(experience));
  });
}

export interface EditCanvasInput {
  readonly key: string;
  readonly canvas: CanvasShape;
  readonly note?: string;
  readonly authorRef?: string;
}

/** Saves an edited canvas from the visual builder and appends a version (live editing). */
export class EditCanvas implements UseCase<EditCanvasInput, ExperienceOutput, DomainError> {
  constructor(private readonly deps: ExperienceDeps) {}
  async execute(input: EditCanvasInput): Promise<Result<ExperienceOutput, DomainError>> {
    const canvas = Canvas.create(input.canvas);
    if (!canvas.ok) return err(canvas.error);
    return withExperience(this.deps, input.key, (e) => e.editCanvas(canvas.value, input.authorRef ?? "system", input.note ?? "edit", this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface AdvanceExperienceInput {
  readonly key: string;
  readonly to: "preview" | "draft" | "published" | "archived";
}

/** Advances the experience lifecycle (preview / back to draft / publish / archive). Publish is idempotent. */
export class AdvanceExperience implements UseCase<AdvanceExperienceInput, ExperienceOutput, DomainError> {
  constructor(private readonly deps: ExperienceDeps) {}
  async execute(input: AdvanceExperienceInput): Promise<Result<ExperienceOutput, DomainError>> {
    return withExperience(this.deps, input.key, (e) => {
      const eventId = this.deps.idGenerator.generate();
      const now = this.deps.clock.now();
      if (input.to === "preview") e.preview(eventId, now);
      else if (input.to === "draft") e.backToDraft(eventId, now);
      else if (input.to === "published") e.publish(eventId, now);
      else if (input.to === "archived") e.archive(eventId, now);
      else throw new BusinessRuleError(`"${input.to as string}" is not a permitted experience transition`);
    });
  }
}

export interface ScheduleExperienceInput {
  readonly key: string;
  readonly publishAt: string;
}

/** Schedules an experience to publish at a future time. */
export class ScheduleExperience implements UseCase<ScheduleExperienceInput, ExperienceOutput, DomainError> {
  constructor(private readonly deps: ExperienceDeps) {}
  async execute(input: ScheduleExperienceInput): Promise<Result<ExperienceOutput, DomainError>> {
    const publishAt = new Date(input.publishAt);
    if (Number.isNaN(publishAt.getTime())) return err(new ValidationError("Invalid schedule", [{ field: "publishAt", message: "must be an ISO date" }]));
    return withExperience(this.deps, input.key, (e) => e.schedule(publishAt, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface RollbackExperienceInput {
  readonly key: string;
  readonly versionNumber: number;
  readonly authorRef?: string;
}

/** Rolls an experience back to an earlier canvas version (restored as a new current version). */
export class RollbackExperience implements UseCase<RollbackExperienceInput, ExperienceOutput, DomainError> {
  constructor(private readonly deps: ExperienceDeps) {}
  async execute(input: RollbackExperienceInput): Promise<Result<ExperienceOutput, DomainError>> {
    return withExperience(this.deps, input.key, (e) => e.rollback(input.versionNumber, input.authorRef ?? "system", this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}
