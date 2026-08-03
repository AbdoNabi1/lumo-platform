import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import { SeoChanged, type SeoEventName } from "./events/seo-changed.event";

export interface RobotsRule {
  readonly userAgent: string;
  readonly allow: readonly string[];
  readonly disallow: readonly string[];
}

interface RobotsPolicyProps {
  readonly key: string;
  rules: RobotsRule[];
  sitemapUrl: string | null;
}

/** A robots policy (`robots.txt` model) — user-agent allow/disallow rules + sitemap pointer. Owned by SEO. */
export class RobotsPolicy extends AggregateRoot<RobotsPolicyProps> {
  static create(id: UniqueEntityId, key: string, eventId: string, occurredAt: Date): RobotsPolicy {
    if (key.trim().length === 0) throw new BusinessRuleError("A robots policy needs a key");
    const policy = new RobotsPolicy({ key: key.trim(), rules: [{ userAgent: "*", allow: [], disallow: [] }], sitemapUrl: null }, id);
    policy.emit("seo.robots_policy.updated", eventId, occurredAt);
    return policy;
  }

  static reconstitute(id: UniqueEntityId, base: { readonly key: string; readonly rules: readonly RobotsRule[]; readonly sitemapUrl: string | null; readonly version: number }): RobotsPolicy {
    return new RobotsPolicy({ key: base.key, rules: base.rules.map((r) => ({ userAgent: r.userAgent, allow: [...r.allow], disallow: [...r.disallow] })), sitemapUrl: base.sitemapUrl }, id, base.version);
  }

  update(rules: readonly RobotsRule[], sitemapUrl: string | null, eventId: string, occurredAt: Date): void {
    if (rules.length === 0) throw new BusinessRuleError("A robots policy needs at least one rule");
    this.props.rules = rules.map((r) => ({ userAgent: r.userAgent, allow: [...r.allow], disallow: [...r.disallow] }));
    this.props.sitemapUrl = sitemapUrl === null || sitemapUrl.trim().length === 0 ? null : sitemapUrl.trim();
    this.emit("seo.robots_policy.updated", eventId, occurredAt);
  }

  get key(): string { return this.props.key; }
  get rules(): readonly RobotsRule[] { return this.props.rules; }
  get sitemapUrl(): string | null { return this.props.sitemapUrl; }

  private emit(event: SeoEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(new SeoChanged({ eventId, aggregateId: this.id, occurredAt }, { aggregateId: this.id.toString(), aggregate: "robots_policy", key: this.props.key, event, status: "active" }));
  }
}
