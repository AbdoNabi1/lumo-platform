import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import { SeoChanged, type SeoEventName } from "./events/seo-changed.event";
import { RobotsDirective } from "./value-objects/seo";

export type SeoStatus = "draft" | "published";

interface SeoProfileProps {
  /** The target this SEO profile describes, by ref (e.g. `page:home`) — SEO never owns the target. */
  readonly targetRef: string;
  title: string;
  description: string;
  canonicalUrl: string | null;
  robots: RobotsDirective;
  openGraph: Record<string, string>;
  twitter: Record<string, string>;
  jsonLd: string | null;
  localeRef: string | null;
  status: SeoStatus;
}

/**
 * An SEO profile — the metadata (title/description/canonical/OpenGraph/Twitter Cards/JSON-LD/robots) for a target
 * referenced by ref. Owns METADATA only; consumes content (never owns pages). Localized via `localeRef`.
 */
export class SeoProfile extends AggregateRoot<SeoProfileProps> {
  static create(id: UniqueEntityId, targetRef: string, title: string, description: string, eventId: string, occurredAt: Date): SeoProfile {
    if (targetRef.trim().length === 0) throw new BusinessRuleError("An SEO profile needs a target ref");
    const profile = new SeoProfile(
      { targetRef: targetRef.trim(), title, description, canonicalUrl: null, robots: RobotsDirective.create(true, true), openGraph: {}, twitter: {}, jsonLd: null, localeRef: null, status: "draft" },
      id,
    );
    profile.emit("seo.seo_profile.created", eventId, occurredAt);
    return profile;
  }

  static reconstitute(
    id: UniqueEntityId,
    base: { readonly targetRef: string; readonly title: string; readonly description: string; readonly canonicalUrl: string | null; readonly robots: RobotsDirective; readonly openGraph: Readonly<Record<string, string>>; readonly twitter: Readonly<Record<string, string>>; readonly jsonLd: string | null; readonly localeRef: string | null; readonly status: SeoStatus; readonly version: number },
  ): SeoProfile {
    return new SeoProfile(
      { targetRef: base.targetRef, title: base.title, description: base.description, canonicalUrl: base.canonicalUrl, robots: base.robots, openGraph: { ...base.openGraph }, twitter: { ...base.twitter }, jsonLd: base.jsonLd, localeRef: base.localeRef, status: base.status },
      id,
      base.version,
    );
  }

  setMeta(title: string, description: string, eventId: string, occurredAt: Date): void {
    this.props.title = title;
    this.props.description = description;
    this.emit("seo.seo_profile.updated", eventId, occurredAt);
  }

  setCanonical(url: string | null, eventId: string, occurredAt: Date): void {
    this.props.canonicalUrl = url === null || url.trim().length === 0 ? null : url.trim();
    this.emit("seo.seo_profile.updated", eventId, occurredAt);
  }

  setRobots(index: boolean, follow: boolean, eventId: string, occurredAt: Date): void {
    this.props.robots = RobotsDirective.create(index, follow);
    this.emit("seo.seo_profile.updated", eventId, occurredAt);
  }

  setOpenGraph(tags: Readonly<Record<string, string>>, eventId: string, occurredAt: Date): void {
    this.props.openGraph = { ...tags };
    this.emit("seo.seo_profile.updated", eventId, occurredAt);
  }

  setTwitter(tags: Readonly<Record<string, string>>, eventId: string, occurredAt: Date): void {
    this.props.twitter = { ...tags };
    this.emit("seo.seo_profile.updated", eventId, occurredAt);
  }

  setJsonLd(json: string | null, eventId: string, occurredAt: Date): void {
    this.props.jsonLd = json === null || json.trim().length === 0 ? null : json;
    this.emit("seo.seo_profile.updated", eventId, occurredAt);
  }

  localize(localeRef: string, eventId: string, occurredAt: Date): void {
    if (localeRef.trim().length === 0) throw new BusinessRuleError("A locale ref is required");
    this.props.localeRef = localeRef.trim();
    this.emit("seo.seo_profile.updated", eventId, occurredAt);
  }

  publish(eventId: string, occurredAt: Date): void {
    if (this.props.title.trim().length === 0) throw new BusinessRuleError("An SEO profile needs a title before publishing");
    this.props.status = "published";
    this.emit("seo.seo_profile.published", eventId, occurredAt);
  }

  get targetRef(): string { return this.props.targetRef; }
  get title(): string { return this.props.title; }
  get description(): string { return this.props.description; }
  get canonicalUrl(): string | null { return this.props.canonicalUrl; }
  get robots(): RobotsDirective { return this.props.robots; }
  get openGraph(): Readonly<Record<string, string>> { return this.props.openGraph; }
  get twitter(): Readonly<Record<string, string>> { return this.props.twitter; }
  get jsonLd(): string | null { return this.props.jsonLd; }
  get localeRef(): string | null { return this.props.localeRef; }
  get status(): SeoStatus { return this.props.status; }

  private emit(event: SeoEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(new SeoChanged({ eventId, aggregateId: this.id, occurredAt }, { aggregateId: this.id.toString(), aggregate: "seo_profile", key: this.props.targetRef, event, status: this.props.status }));
  }
}
