import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, BusinessRuleError, NotFoundError } from "@platform/utils";
import { Theme, type ThemeMode, type ThemeSource } from "../domain/theme";
import type { ThemeRepository } from "../domain/repositories";
import type { ThemeVariablesProps } from "../domain/value-objects/theme-variables";
import type { ThemePresetProvider } from "./theme-preset.port";

export interface ThemeDeps {
  readonly themes: ThemeRepository;
  readonly presets: ThemePresetProvider;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface ThemeOutput {
  readonly key: string;
  readonly mode: string;
  readonly status: string;
  readonly version: number;
  readonly variableCount: number;
  readonly publishedVersion?: number;
}

function present(theme: Theme): ThemeOutput {
  return { key: theme.key, mode: theme.mode, status: theme.status, version: theme.currentVersionNumber, variableCount: theme.variables.size, ...(theme.publishedVersion !== null ? { publishedVersion: theme.publishedVersion } : {}) };
}

export interface CreateThemeInput {
  readonly key: string;
  readonly name: string;
  readonly mode: ThemeMode;
  readonly baseThemeRef?: string;
  readonly source?: ThemeSource;
  /** Optional initial overrides on top of the design-token preset for the mode. */
  readonly overrides?: Partial<ThemeVariablesProps>;
}

/** Creates a theme seeded from the design-token preset for its mode (idempotent per key). */
export class CreateTheme implements UseCase<CreateThemeInput, ThemeOutput, DomainError> {
  constructor(private readonly deps: ThemeDeps) {}
  async execute(input: CreateThemeInput): Promise<Result<ThemeOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<ThemeOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.themes.findByKey(input.key, tx);
      if (existing !== null) return ok(present(existing));
      let variables = this.deps.presets.preset(input.mode);
      if (input.overrides !== undefined) variables = variables.merge(input.overrides);
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let theme: Theme;
      try {
        theme = Theme.create(id, { key: input.key, name: input.name, mode: input.mode, variables, ...(input.baseThemeRef !== undefined ? { baseThemeRef: input.baseThemeRef } : {}), ...(input.source !== undefined ? { source: input.source } : {}) }, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.themes.save(theme, tx);
      return ok(present(theme));
    });
  }
}

async function withTheme(deps: ThemeDeps, key: string, apply: (t: Theme) => void): Promise<Result<ThemeOutput, DomainError>> {
  return deps.unitOfWork.run<Result<ThemeOutput, DomainError>>(async (tx) => {
    const theme = await deps.themes.findByKey(key, tx);
    if (theme === null) return err(new NotFoundError("Theme not found"));
    try {
      apply(theme);
    } catch (error) {
      if (isDomainError(error)) return err(error);
      throw error;
    }
    await deps.themes.save(theme, tx);
    return ok(present(theme));
  });
}

export interface OverrideThemeInput {
  readonly key: string;
  readonly overrides: Partial<ThemeVariablesProps>;
  readonly note?: string;
}

/** Applies merchant theme overrides (shallow per-group merge) and appends a version. */
export class OverrideTheme implements UseCase<OverrideThemeInput, ThemeOutput, DomainError> {
  constructor(private readonly deps: ThemeDeps) {}
  async execute(input: OverrideThemeInput): Promise<Result<ThemeOutput, DomainError>> {
    return withTheme(this.deps, input.key, (t) => t.override(input.overrides, input.note ?? "override", this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface AdvanceThemeInput {
  readonly key: string;
  readonly to: "published" | "archived";
}

/** Advances the theme lifecycle (publish / archive). Publish is idempotent. */
export class AdvanceTheme implements UseCase<AdvanceThemeInput, ThemeOutput, DomainError> {
  constructor(private readonly deps: ThemeDeps) {}
  async execute(input: AdvanceThemeInput): Promise<Result<ThemeOutput, DomainError>> {
    return withTheme(this.deps, input.key, (t) => {
      const eventId = this.deps.idGenerator.generate();
      const now = this.deps.clock.now();
      if (input.to === "published") t.publish(eventId, now);
      else if (input.to === "archived") t.archive(eventId, now);
      else throw new BusinessRuleError(`"${input.to as string}" is not a permitted theme transition`);
    });
  }
}

export interface RollbackThemeInput {
  readonly key: string;
  readonly versionNumber: number;
}

/** Rolls a theme back to an earlier version (restored as a new current version). */
export class RollbackTheme implements UseCase<RollbackThemeInput, ThemeOutput, DomainError> {
  constructor(private readonly deps: ThemeDeps) {}
  async execute(input: RollbackThemeInput): Promise<Result<ThemeOutput, DomainError>> {
    return withTheme(this.deps, input.key, (t) => t.rollback(input.versionNumber, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}
