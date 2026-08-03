import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import { SeoChanged, type SeoEventName } from "./events/seo-changed.event";
import { type SitemapEntry } from "./value-objects/seo";

interface SitemapProps {
  readonly key: string;
  readonly localeRef: string | null;
  entries: SitemapEntry[];
  lastGeneratedAt: Date | null;
}

/** A sitemap — a named, regeneratable set of URL entries. Consumes content by ref; SEO owns sitemap metadata only. */
export class Sitemap extends AggregateRoot<SitemapProps> {
  static create(id: UniqueEntityId, key: string, localeRef: string | null, eventId: string, occurredAt: Date): Sitemap {
    if (key.trim().length === 0) throw new BusinessRuleError("A sitemap needs a key");
    const sitemap = new Sitemap({ key: key.trim(), localeRef: localeRef?.trim() ?? null, entries: [], lastGeneratedAt: null }, id);
    sitemap.emit("seo.sitemap.generated", eventId, occurredAt);
    return sitemap;
  }

  static reconstitute(id: UniqueEntityId, base: { readonly key: string; readonly localeRef: string | null; readonly lastGeneratedAt: Date | null; readonly version: number }, extras: { readonly entries?: readonly SitemapEntry[] } = {}): Sitemap {
    return new Sitemap({ key: base.key, localeRef: base.localeRef, entries: [...(extras.entries ?? [])], lastGeneratedAt: base.lastGeneratedAt }, id, base.version);
  }

  /** Regenerates the sitemap with a fresh set of entries (replay-safe — full replace). */
  generate(entries: readonly SitemapEntry[], generatedAt: Date, eventId: string, occurredAt: Date): void {
    this.props.entries = [...entries];
    this.props.lastGeneratedAt = generatedAt;
    this.emit("seo.sitemap.generated", eventId, occurredAt);
  }

  get key(): string { return this.props.key; }
  get localeRef(): string | null { return this.props.localeRef; }
  get entries(): readonly SitemapEntry[] { return this.props.entries; }
  get lastGeneratedAt(): Date | null { return this.props.lastGeneratedAt; }

  private emit(event: SeoEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(new SeoChanged({ eventId, aggregateId: this.id, occurredAt }, { aggregateId: this.id.toString(), aggregate: "sitemap", key: this.props.key, event, status: "generated" }));
  }
}
