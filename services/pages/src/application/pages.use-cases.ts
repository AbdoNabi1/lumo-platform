import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError, UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, BusinessRuleError, NotFoundError } from "@platform/utils";
import { Page, isPageKind, type PageKind, type PageSource } from "../domain/page";
import type { PageRepository, TemplateRepository } from "../domain/repositories";
import { Template } from "../domain/template";
import { RoutePath } from "../domain/value-objects/route-path";

export interface PagesDeps {
  readonly pages: PageRepository;
  readonly templates: TemplateRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface PageOutput {
  readonly key: string;
  readonly path: string;
  readonly kind: string;
  readonly status: string;
  readonly experienceRef?: string;
}

function presentPage(page: Page): PageOutput {
  return { key: page.key, path: page.path.value, kind: page.kind, status: page.status, ...(page.experienceRef !== null ? { experienceRef: page.experienceRef } : {}) };
}

export interface CreatePageInput {
  readonly key: string;
  readonly path: string;
  readonly kind: PageKind;
  readonly experienceRef?: string;
  readonly seoRef?: string;
  readonly themeRef?: string;
  readonly localeRef?: string;
  readonly templateRef?: string;
  readonly source?: PageSource;
}

/** Creates a page (draft; idempotent per key; rejects a duplicate route for the same locale). */
export class CreatePage implements UseCase<CreatePageInput, PageOutput, DomainError> {
  constructor(private readonly deps: PagesDeps) {}
  async execute(input: CreatePageInput): Promise<Result<PageOutput, DomainError>> {
    if (!isPageKind(input.kind)) return err(new BusinessRuleError(`Unknown page kind "${input.kind}"`));
    const path = RoutePath.create(input.path);
    if (!path.ok) return err(path.error);
    return this.deps.unitOfWork.run<Result<PageOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.pages.findByKey(input.key, tx);
      if (existing !== null) return ok(presentPage(existing));
      const clash = await this.deps.pages.findByPath(path.value.value, input.localeRef ?? null, tx);
      if (clash !== null) return err(new BusinessRuleError(`Route "${input.path}" is already used by page "${clash.key}"`));
      let experienceRef = input.experienceRef;
      if (input.templateRef !== undefined && experienceRef === undefined) {
        const template = await this.deps.templates.findByKey(input.templateRef, tx);
        if (template === null) return err(new NotFoundError("Template not found"));
        experienceRef = template.experienceRef ?? undefined;
      }
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let page: Page;
      try {
        page = Page.create(id, { key: input.key, path: path.value, kind: input.kind, ...(experienceRef !== undefined ? { experienceRef } : {}), ...(input.seoRef !== undefined ? { seoRef: input.seoRef } : {}), ...(input.themeRef !== undefined ? { themeRef: input.themeRef } : {}), ...(input.localeRef !== undefined ? { localeRef: input.localeRef } : {}), ...(input.templateRef !== undefined ? { templateRef: input.templateRef } : {}), ...(input.source !== undefined ? { source: input.source } : {}) }, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.pages.save(page, tx);
      return ok(presentPage(page));
    });
  }
}

export interface ConfigurePageInput {
  readonly key: string;
  readonly path?: string;
  readonly experienceRef?: string | null;
  readonly seoRef?: string | null;
  readonly themeRef?: string | null;
  readonly localeRef?: string | null;
  readonly templateRef?: string | null;
}

/** Rebinds a page's route and/or references (experience/seo/theme/locale/template). */
export class ConfigurePage implements UseCase<ConfigurePageInput, PageOutput, DomainError> {
  constructor(private readonly deps: PagesDeps) {}
  async execute(input: ConfigurePageInput): Promise<Result<PageOutput, DomainError>> {
    let path: RoutePath | undefined;
    if (input.path !== undefined) {
      const built = RoutePath.create(input.path);
      if (!built.ok) return err(built.error);
      path = built.value;
    }
    return this.deps.unitOfWork.run<Result<PageOutput, DomainError>>(async (tx) => {
      const page = await this.deps.pages.findByKey(input.key, tx);
      if (page === null) return err(new NotFoundError("Page not found"));
      try {
        page.configure({ ...(path !== undefined ? { path } : {}), ...(input.experienceRef !== undefined ? { experienceRef: input.experienceRef } : {}), ...(input.seoRef !== undefined ? { seoRef: input.seoRef } : {}), ...(input.themeRef !== undefined ? { themeRef: input.themeRef } : {}), ...(input.localeRef !== undefined ? { localeRef: input.localeRef } : {}), ...(input.templateRef !== undefined ? { templateRef: input.templateRef } : {}) }, this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.pages.save(page, tx);
      return ok(presentPage(page));
    });
  }
}

export interface AdvancePageInput {
  readonly key: string;
  readonly to: "published" | "archived";
}

/** Advances a page's lifecycle (publish / archive). Publish is idempotent. */
export class AdvancePage implements UseCase<AdvancePageInput, PageOutput, DomainError> {
  constructor(private readonly deps: PagesDeps) {}
  async execute(input: AdvancePageInput): Promise<Result<PageOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<PageOutput, DomainError>>(async (tx) => {
      const page = await this.deps.pages.findByKey(input.key, tx);
      if (page === null) return err(new NotFoundError("Page not found"));
      try {
        if (input.to === "published") page.publish(this.deps.idGenerator.generate(), this.deps.clock.now());
        else if (input.to === "archived") page.archive(this.deps.idGenerator.generate(), this.deps.clock.now());
        else throw new BusinessRuleError(`"${input.to as string}" is not a permitted page transition`);
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.pages.save(page, tx);
      return ok(presentPage(page));
    });
  }
}

export interface TemplateOutput {
  readonly key: string;
  readonly kind: string;
  readonly status: string;
}

function presentTemplate(t: Template): TemplateOutput {
  return { key: t.key, kind: t.kind, status: t.status };
}

export interface CreateTemplateInput {
  readonly key: string;
  readonly name: string;
  readonly kind: PageKind;
  readonly experienceRef?: string;
  readonly publish?: boolean;
}

/** Creates a reusable page template (idempotent per key), optionally publishing it. */
export class CreateTemplate implements UseCase<CreateTemplateInput, TemplateOutput, DomainError> {
  constructor(private readonly deps: PagesDeps) {}
  async execute(input: CreateTemplateInput): Promise<Result<TemplateOutput, DomainError>> {
    if (!isPageKind(input.kind)) return err(new BusinessRuleError(`Unknown page kind "${input.kind}"`));
    return this.deps.unitOfWork.run<Result<TemplateOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.templates.findByKey(input.key, tx);
      if (existing !== null) return ok(presentTemplate(existing));
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      let template: Template;
      try {
        template = Template.create(id, { key: input.key, name: input.name, kind: input.kind, ...(input.experienceRef !== undefined ? { experienceRef: input.experienceRef } : {}) }, this.deps.idGenerator.generate(), this.deps.clock.now());
        if (input.publish === true) template.publish(this.deps.idGenerator.generate(), this.deps.clock.now());
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.templates.save(template, tx);
      return ok(presentTemplate(template));
    });
  }
}
