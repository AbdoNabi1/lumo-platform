import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { Page } from "../domain/page";
import type { PageRepository, TemplateRepository } from "../domain/repositories";
import type { Template } from "../domain/template";

export interface InMemoryPagesRepositoriesDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

export class InMemoryPageRepository implements PageRepository {
  private readonly store = new Map<string, Page>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryPagesRepositoriesDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(page: Page, tx?: unknown): Promise<void> {
    this.store.set(page.id.toString(), page);
    await this.outbox.write(page.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<Page | null> {
    return this.store.get(id) ?? null;
  }

  async findByRoutePath(routePath: string): Promise<Page | null> {
    for (const page of this.store.values()) {
      if (page.routePath.value === routePath) return page;
    }
    return null;
  }
}

export class InMemoryTemplateRepository implements TemplateRepository {
  private readonly store = new Map<string, Template>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryPagesRepositoriesDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(template: Template, tx?: unknown): Promise<void> {
    this.store.set(template.id.toString(), template);
    await this.outbox.write(template.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<Template | null> {
    return this.store.get(id) ?? null;
  }

  async findByName(name: string): Promise<Template | null> {
    for (const template of this.store.values()) {
      if (template.name === name) return template;
    }
    return null;
  }
}
