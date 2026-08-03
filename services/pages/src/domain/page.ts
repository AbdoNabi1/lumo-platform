import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import { PagesTransitioned, type PagesEventName } from "./events/pages-transitioned.event";
import { type RoutePath } from "./value-objects/route-path";

/** The kind of page. Closed set — new surfaces are added deliberately, not via free-text. */
export type PageKind = "landing" | "marketing" | "store" | "blog" | "static" | "system";

export const PAGE_KINDS: readonly PageKind[] = ["landing", "marketing", "store", "blog", "static", "system"];

export function isPageKind(value: string): value is PageKind {
  return (PAGE_KINDS as readonly string[]).includes(value);
}

export type PageStatus = "draft" | "published" | "archived";
export type PageSource = "manual" | "ai" | "marketplace" | "plugin";

interface PageProps {
  readonly key: string;
  path: RoutePath;
  readonly kind: PageKind;
  /** The Experience (layout) this page renders, by ref. Pages never store layout/content — they reference it. */
  experienceRef: string | null;
  seoRef: string | null;
  themeRef: string | null;
  localeRef: string | null;
  templateRef: string | null;
  status: PageStatus;
  readonly source: PageSource;
}

/**
 * A dynamic page — a route bound to an Experience (layout), a SeoProfile (metadata), a Theme and a Locale, all BY
 * REF. Owns ROUTING only; it never stores duplicated content. Supports dynamic routing (`:param`), reusable
 * templates and localized routes. Publishing is idempotent + replay-safe.
 */
export class Page extends AggregateRoot<PageProps> {
  static create(
    id: UniqueEntityId,
    input: { readonly key: string; readonly path: RoutePath; readonly kind: PageKind; readonly experienceRef?: string | null; readonly seoRef?: string | null; readonly themeRef?: string | null; readonly localeRef?: string | null; readonly templateRef?: string | null; readonly source?: PageSource },
    eventId: string,
    occurredAt: Date,
  ): Page {
    if (input.key.trim().length === 0) throw new BusinessRuleError("A page needs a key");
    const page = new Page(
      { key: input.key.trim(), path: input.path, kind: input.kind, experienceRef: input.experienceRef?.trim() ?? null, seoRef: input.seoRef?.trim() ?? null, themeRef: input.themeRef?.trim() ?? null, localeRef: input.localeRef?.trim() ?? null, templateRef: input.templateRef?.trim() ?? null, status: "draft", source: input.source ?? "manual" },
      id,
    );
    page.emit("pages.page.created", eventId, occurredAt);
    return page;
  }

  static reconstitute(
    id: UniqueEntityId,
    base: { readonly key: string; readonly path: RoutePath; readonly kind: PageKind; readonly experienceRef: string | null; readonly seoRef: string | null; readonly themeRef: string | null; readonly localeRef: string | null; readonly templateRef: string | null; readonly status: PageStatus; readonly source: PageSource; readonly version: number },
  ): Page {
    return new Page(
      { key: base.key, path: base.path, kind: base.kind, experienceRef: base.experienceRef, seoRef: base.seoRef, themeRef: base.themeRef, localeRef: base.localeRef, templateRef: base.templateRef, status: base.status, source: base.source },
      id,
      base.version,
    );
  }

  /** Rebinds the page's references (experience/seo/theme/locale/template) and/or route. */
  configure(input: { path?: RoutePath; experienceRef?: string | null; seoRef?: string | null; themeRef?: string | null; localeRef?: string | null; templateRef?: string | null }, eventId: string, occurredAt: Date): void {
    if (this.props.status === "archived") throw new BusinessRuleError("An archived page cannot be configured");
    if (input.path !== undefined) this.props.path = input.path;
    if (input.experienceRef !== undefined) this.props.experienceRef = input.experienceRef?.trim() ?? null;
    if (input.seoRef !== undefined) this.props.seoRef = input.seoRef?.trim() ?? null;
    if (input.themeRef !== undefined) this.props.themeRef = input.themeRef?.trim() ?? null;
    if (input.localeRef !== undefined) this.props.localeRef = input.localeRef?.trim() ?? null;
    if (input.templateRef !== undefined) this.props.templateRef = input.templateRef?.trim() ?? null;
    if (this.props.status === "published") this.props.status = "draft"; // a change unpublishes
    this.emit("pages.page.updated", eventId, occurredAt);
  }

  publish(eventId: string, occurredAt: Date): void {
    if (this.props.status === "published") return; // idempotent
    if (this.props.status === "archived") throw new BusinessRuleError("An archived page cannot be published");
    if (this.props.experienceRef === null) throw new BusinessRuleError("A page needs an experience before publishing");
    this.props.status = "published";
    this.emit("pages.page.published", eventId, occurredAt);
  }

  archive(eventId: string, occurredAt: Date): void {
    if (this.props.status === "archived") throw new BusinessRuleError("Page is already archived");
    this.props.status = "archived";
    this.emit("pages.page.archived", eventId, occurredAt);
  }

  get key(): string { return this.props.key; }
  get path(): RoutePath { return this.props.path; }
  get kind(): PageKind { return this.props.kind; }
  get experienceRef(): string | null { return this.props.experienceRef; }
  get seoRef(): string | null { return this.props.seoRef; }
  get themeRef(): string | null { return this.props.themeRef; }
  get localeRef(): string | null { return this.props.localeRef; }
  get templateRef(): string | null { return this.props.templateRef; }
  get status(): PageStatus { return this.props.status; }
  get source(): PageSource { return this.props.source; }

  private emit(event: PagesEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(new PagesTransitioned({ eventId, aggregateId: this.id, occurredAt }, { aggregateId: this.id.toString(), aggregate: "page", key: this.props.key, event, status: this.props.status }));
  }
}
