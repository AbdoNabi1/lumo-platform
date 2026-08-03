import type { Page } from "./page";
import type { Template } from "./template";

/** Persists pages (keyed by key). Tenant-scoped, optimistic-locked, same-tx outbox. */
export interface PageRepository {
  save(page: Page, tx?: unknown): Promise<void>;
  findByKey(key: string, tx?: unknown): Promise<Page | null>;
  findByPath(path: string, localeRef: string | null, tx?: unknown): Promise<Page | null>;
}

/** Persists page templates (keyed by key). Tenant-scoped, optimistic-locked, same-tx outbox. */
export interface TemplateRepository {
  save(template: Template, tx?: unknown): Promise<void>;
  findByKey(key: string, tx?: unknown): Promise<Template | null>;
}
