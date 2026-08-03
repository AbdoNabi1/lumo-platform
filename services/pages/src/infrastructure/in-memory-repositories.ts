import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { Page } from "../domain/page";
import type { PageRepository, TemplateRepository } from "../domain/repositories";
import type { Template } from "../domain/template";

export interface InMemoryPagesRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

function routeKey(path: string, localeRef: string | null): string {
  return `${localeRef ?? "-"}::${path}`;
}

/** In-memory `PageRepository`. Writes events to the outbox on save; indexes by key + route. */
export class InMemoryPageRepository implements PageRepository {
  private readonly byKey = new Map<string, Page>();
  private readonly byRoute = new Map<string, string>();
  private readonly deps: InMemoryPagesRepositoryDeps;

  constructor(deps: InMemoryPagesRepositoryDeps) {
    this.deps = deps;
  }

  async save(page: Page, tx?: unknown): Promise<void> {
    this.byKey.set(page.key, page);
    this.byRoute.set(routeKey(page.path.value, page.localeRef), page.key);
    await this.deps.outbox.write(page.pullDomainEvents(), this.deps.context, tx);
  }

  async findByKey(key: string): Promise<Page | null> {
    return this.byKey.get(key) ?? null;
  }

  async findByPath(path: string, localeRef: string | null): Promise<Page | null> {
    const key = this.byRoute.get(routeKey(path, localeRef));
    return key === undefined ? null : this.byKey.get(key) ?? null;
  }
}

/** In-memory `TemplateRepository`. Writes events to the outbox on save; indexes by key. */
export class InMemoryTemplateRepository implements TemplateRepository {
  private readonly store = new Map<string, Template>();
  private readonly deps: InMemoryPagesRepositoryDeps;

  constructor(deps: InMemoryPagesRepositoryDeps) {
    this.deps = deps;
  }

  async save(template: Template, tx?: unknown): Promise<void> {
    this.store.set(template.key, template);
    await this.deps.outbox.write(template.pullDomainEvents(), this.deps.context, tx);
  }

  async findByKey(key: string): Promise<Template | null> {
    return this.store.get(key) ?? null;
  }
}
