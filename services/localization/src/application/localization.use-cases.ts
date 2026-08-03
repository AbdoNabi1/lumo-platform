import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, BusinessRuleError, NotFoundError } from "@platform/utils";
import { Locale, type TextDirection } from "../domain/locale";
import type { LocaleRepository, TranslationSetRepository } from "../domain/repositories";
import { TranslationSet } from "../domain/translation-set";
import { LocaleCode } from "../domain/value-objects/locale-code";
import type { TranslationStatusValue } from "../domain/value-objects/translation-status";

export interface LocalizationDeps {
  readonly locales: LocaleRepository;
  readonly sets: TranslationSetRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface LocaleOutput {
  readonly code: string;
  readonly status: string;
  readonly isDefault: boolean;
}

export interface RegisterLocaleInput {
  readonly code: string;
  readonly name: string;
  readonly direction?: TextDirection;
}

/** Registers a locale in the tenant registry (idempotent per code). */
export class RegisterLocale implements UseCase<RegisterLocaleInput, LocaleOutput, DomainError> {
  constructor(private readonly deps: LocalizationDeps) {}
  async execute(input: RegisterLocaleInput): Promise<Result<LocaleOutput, DomainError>> {
    const code = LocaleCode.create(input.code);
    if (!code.ok) return err(code.error);
    return this.deps.unitOfWork.run<Result<LocaleOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.locales.findByCode(code.value.value, tx);
      if (existing !== null) return ok({ code: existing.code.value, status: existing.status, isDefault: existing.isDefault });
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let locale: Locale;
      try {
        locale = Locale.create(id, code.value, input.name, input.direction ?? "ltr", this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.locales.save(locale, tx);
      return ok({ code: locale.code.value, status: locale.status, isDefault: locale.isDefault });
    });
  }
}

async function withLocale(deps: LocalizationDeps, code: string, apply: (l: Locale) => void): Promise<Result<LocaleOutput, DomainError>> {
  return deps.unitOfWork.run<Result<LocaleOutput, DomainError>>(async (tx) => {
    const locale = await deps.locales.findByCode(code, tx);
    if (locale === null) return err(new NotFoundError("Locale not found"));
    try {
      apply(locale);
    } catch (error) {
      if (isDomainError(error)) return err(error);
      throw error;
    }
    await deps.locales.save(locale, tx);
    return ok({ code: locale.code.value, status: locale.status, isDefault: locale.isDefault });
  });
}

export interface LocaleActionInput {
  readonly code: string;
  readonly to: "enabled" | "disabled" | "default";
}

/** Enables / disables / promotes a locale to default. */
export class UpdateLocale implements UseCase<LocaleActionInput, LocaleOutput, DomainError> {
  constructor(private readonly deps: LocalizationDeps) {}
  async execute(input: LocaleActionInput): Promise<Result<LocaleOutput, DomainError>> {
    return withLocale(this.deps, input.code, (l) => {
      const eventId = this.deps.idGenerator.generate();
      const now = this.deps.clock.now();
      if (input.to === "enabled") l.enable(eventId, now);
      else if (input.to === "disabled") l.disable(eventId, now);
      else if (input.to === "default") l.makeDefault(eventId, now);
      else throw new BusinessRuleError(`"${input.to as string}" is not a permitted locale action`);
    });
  }
}

export interface TranslationSetOutput {
  readonly key: string;
  readonly entryCount: number;
  readonly fallbackChain: readonly string[];
}

function presentSet(set: TranslationSet): TranslationSetOutput {
  return { key: set.key, entryCount: set.translations.length, fallbackChain: [...set.fallbackChain] };
}

export interface CreateTranslationSetInput {
  readonly key: string;
  readonly defaultLocaleRef: string;
}

/** Creates a translation set (idempotent per key). */
export class CreateTranslationSet implements UseCase<CreateTranslationSetInput, TranslationSetOutput, DomainError> {
  constructor(private readonly deps: LocalizationDeps) {}
  async execute(input: CreateTranslationSetInput): Promise<Result<TranslationSetOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<TranslationSetOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.sets.findByKey(input.key, tx);
      if (existing !== null) return ok(presentSet(existing));
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let set: TranslationSet;
      try {
        set = TranslationSet.create(id, input.key, input.defaultLocaleRef, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.sets.save(set, tx);
      return ok(presentSet(set));
    });
  }
}

async function withSet(deps: LocalizationDeps, key: string, apply: (s: TranslationSet) => void): Promise<Result<TranslationSetOutput, DomainError>> {
  return deps.unitOfWork.run<Result<TranslationSetOutput, DomainError>>(async (tx) => {
    const set = await deps.sets.findByKey(key, tx);
    if (set === null) return err(new NotFoundError("Translation set not found"));
    try {
      apply(set);
    } catch (error) {
      if (isDomainError(error)) return err(error);
      throw error;
    }
    await deps.sets.save(set, tx);
    return ok(presentSet(set));
  });
}

export interface UpsertTranslationInput {
  readonly key: string;
  readonly path: string;
  readonly localeRef: string;
  readonly value: string;
}

/** Adds or updates a translation entry. */
export class UpsertTranslation implements UseCase<UpsertTranslationInput, TranslationSetOutput, DomainError> {
  constructor(private readonly deps: LocalizationDeps) {}
  async execute(input: UpsertTranslationInput): Promise<Result<TranslationSetOutput, DomainError>> {
    return withSet(this.deps, input.key, (s) => s.upsert(input.path, input.localeRef, input.value, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface AdvanceTranslationInput {
  readonly key: string;
  readonly path: string;
  readonly localeRef: string;
  readonly to: TranslationStatusValue;
}

/** Advances a translation entry's review lifecycle. */
export class AdvanceTranslation implements UseCase<AdvanceTranslationInput, TranslationSetOutput, DomainError> {
  constructor(private readonly deps: LocalizationDeps) {}
  async execute(input: AdvanceTranslationInput): Promise<Result<TranslationSetOutput, DomainError>> {
    return withSet(this.deps, input.key, (s) => s.advance(input.path, input.localeRef, input.to, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface SetFallbackChainInput {
  readonly key: string;
  readonly localeRefs: readonly string[];
}

/** Sets the ordered fallback chain for a translation set. */
export class SetFallbackChain implements UseCase<SetFallbackChainInput, TranslationSetOutput, DomainError> {
  constructor(private readonly deps: LocalizationDeps) {}
  async execute(input: SetFallbackChainInput): Promise<Result<TranslationSetOutput, DomainError>> {
    return withSet(this.deps, input.key, (s) => s.setFallbackChain(input.localeRefs, this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}

export interface PublishTranslationSetInput {
  readonly key: string;
}

/** Publishes a translation set (reviewed entries become published; idempotent + replay-safe). */
export class PublishTranslationSet implements UseCase<PublishTranslationSetInput, TranslationSetOutput, DomainError> {
  constructor(private readonly deps: LocalizationDeps) {}
  async execute(input: PublishTranslationSetInput): Promise<Result<TranslationSetOutput, DomainError>> {
    return withSet(this.deps, input.key, (s) => s.publish(this.deps.idGenerator.generate(), this.deps.clock.now()));
  }
}
