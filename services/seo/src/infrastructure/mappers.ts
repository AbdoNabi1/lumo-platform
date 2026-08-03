import { UniqueEntityId } from "@platform/domain";
import type { Result } from "@platform/types";
import { UnexpectedError } from "@platform/utils";
import { Redirect, type RedirectStatus } from "../domain/redirect";
import { RobotsPolicy, type RobotsRule } from "../domain/robots-policy";
import { SeoProfile, type SeoStatus } from "../domain/seo-profile";
import { Sitemap } from "../domain/sitemap";
import { RobotsDirective, SitemapEntry, type RedirectKind } from "../domain/value-objects/seo";

function toArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function toRecord(value: unknown): Readonly<Record<string, string>> {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, string>) : {};
}

function toStringArray(value: unknown): string[] {
  return toArray(value).filter((v): v is string => typeof v === "string");
}

function must<T>(result: Result<T, { message: string }>, what: string): T {
  if (!result.ok) throw new UnexpectedError(`Corrupt SEO row: invalid ${what} (${result.error.message})`);
  return result.value;
}

export interface SeoProfileRow {
  readonly id: string; readonly targetRef: string; readonly title: string; readonly description: string;
  readonly canonicalUrl: string | null; readonly robotsIndex: boolean; readonly robotsFollow: boolean;
  readonly openGraph: unknown; readonly twitter: unknown; readonly jsonLd: string | null; readonly localeRef: string | null;
  readonly status: string; readonly version: number;
}

/** Persistence ↔ aggregate mapping for {@link SeoProfile}. */
export class SeoProfileMapper {
  static toDomain(row: SeoProfileRow): SeoProfile {
    return SeoProfile.reconstitute(UniqueEntityId.from(row.id), {
      targetRef: row.targetRef, title: row.title, description: row.description, canonicalUrl: row.canonicalUrl,
      robots: RobotsDirective.from({ index: row.robotsIndex, follow: row.robotsFollow }), openGraph: toRecord(row.openGraph), twitter: toRecord(row.twitter),
      jsonLd: row.jsonLd, localeRef: row.localeRef, status: row.status as SeoStatus, version: row.version,
    });
  }
  static toRow(p: SeoProfile, tenantId: string) {
    return { id: p.id.toString(), tenantId, version: 1, targetRef: p.targetRef, ...SeoProfileMapper.fields(p) };
  }
  static toUpdate(p: SeoProfile) { return SeoProfileMapper.fields(p); }
  private static fields(p: SeoProfile) {
    return { title: p.title, description: p.description, canonicalUrl: p.canonicalUrl, robotsIndex: p.robots.index, robotsFollow: p.robots.follow, openGraph: { ...p.openGraph }, twitter: { ...p.twitter }, jsonLd: p.jsonLd, localeRef: p.localeRef, status: p.status };
  }
}

export interface RedirectRow {
  readonly id: string; readonly fromPath: string; readonly toPath: string; readonly kind: string; readonly status: string; readonly version: number;
}

/** Persistence ↔ aggregate mapping for {@link Redirect}. */
export class RedirectMapper {
  static toDomain(row: RedirectRow): Redirect {
    return Redirect.reconstitute(UniqueEntityId.from(row.id), { fromPath: row.fromPath, toPath: row.toPath, kind: row.kind as RedirectKind, status: row.status as RedirectStatus, version: row.version });
  }
  static toRow(r: Redirect, tenantId: string) {
    return { id: r.id.toString(), tenantId, version: 1, fromPath: r.fromPath, ...RedirectMapper.fields(r) };
  }
  static toUpdate(r: Redirect) { return RedirectMapper.fields(r); }
  private static fields(r: Redirect) { return { toPath: r.toPath, kind: r.kind, status: r.status }; }
}

export interface SitemapRow {
  readonly id: string; readonly key: string; readonly localeRef: string | null; readonly entries: unknown; readonly lastGeneratedAt: Date | null; readonly version: number;
}

interface StoredEntry { readonly loc: string; readonly changefreq: string; readonly priority: number; readonly lastmod: string | null }

/** Persistence ↔ aggregate mapping for {@link Sitemap}. */
export class SitemapMapper {
  static toDomain(row: SitemapRow): Sitemap {
    const entries = toArray(row.entries).map((raw) => {
      const e = raw as StoredEntry;
      return must(SitemapEntry.create(e.loc, { changefreq: e.changefreq, priority: e.priority, lastmod: e.lastmod }), "entry");
    });
    return Sitemap.reconstitute(UniqueEntityId.from(row.id), { key: row.key, localeRef: row.localeRef, lastGeneratedAt: row.lastGeneratedAt, version: row.version }, { entries });
  }
  static toRow(s: Sitemap, tenantId: string) {
    return { id: s.id.toString(), tenantId, version: 1, key: s.key, localeRef: s.localeRef, ...SitemapMapper.fields(s) };
  }
  static toUpdate(s: Sitemap) { return SitemapMapper.fields(s); }
  private static fields(s: Sitemap) {
    return { lastGeneratedAt: s.lastGeneratedAt, entries: s.entries.map((e) => ({ loc: e.loc, changefreq: e.changefreq, priority: e.priority, lastmod: e.lastmod })) };
  }
}

export interface RobotsPolicyRow {
  readonly id: string; readonly key: string; readonly rules: unknown; readonly sitemapUrl: string | null; readonly version: number;
}

interface StoredRule { readonly userAgent: string; readonly allow: unknown; readonly disallow: unknown }

/** Persistence ↔ aggregate mapping for {@link RobotsPolicy}. */
export class RobotsPolicyMapper {
  static toDomain(row: RobotsPolicyRow): RobotsPolicy {
    const rules: RobotsRule[] = toArray(row.rules).map((raw) => {
      const r = raw as StoredRule;
      return { userAgent: r.userAgent, allow: toStringArray(r.allow), disallow: toStringArray(r.disallow) };
    });
    return RobotsPolicy.reconstitute(UniqueEntityId.from(row.id), { key: row.key, rules: rules.length > 0 ? rules : [{ userAgent: "*", allow: [], disallow: [] }], sitemapUrl: row.sitemapUrl, version: row.version });
  }
  static toRow(p: RobotsPolicy, tenantId: string) {
    return { id: p.id.toString(), tenantId, version: 1, key: p.key, ...RobotsPolicyMapper.fields(p) };
  }
  static toUpdate(p: RobotsPolicy) { return RobotsPolicyMapper.fields(p); }
  private static fields(p: RobotsPolicy) {
    return { rules: p.rules.map((r) => ({ userAgent: r.userAgent, allow: [...r.allow], disallow: [...r.disallow] })), sitemapUrl: p.sitemapUrl };
  }
}
