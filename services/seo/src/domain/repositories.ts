import type { Redirect } from "./redirect";
import type { RobotsPolicy } from "./robots-policy";
import type { SeoProfile } from "./seo-profile";
import type { Sitemap } from "./sitemap";

/** Persists SEO profiles (keyed by target ref). Tenant-scoped, optimistic-locked, same-tx outbox. */
export interface SeoProfileRepository {
  save(profile: SeoProfile, tx?: unknown): Promise<void>;
  findByTargetRef(targetRef: string, tx?: unknown): Promise<SeoProfile | null>;
}

/** Persists redirect rules (keyed by from-path). Tenant-scoped, optimistic-locked, same-tx outbox. */
export interface RedirectRepository {
  save(redirect: Redirect, tx?: unknown): Promise<void>;
  findByFromPath(fromPath: string, tx?: unknown): Promise<Redirect | null>;
}

/** Persists sitemaps (keyed by key). Tenant-scoped, optimistic-locked, same-tx outbox. */
export interface SitemapRepository {
  save(sitemap: Sitemap, tx?: unknown): Promise<void>;
  findByKey(key: string, tx?: unknown): Promise<Sitemap | null>;
}

/** Persists robots policies (keyed by key). Tenant-scoped, optimistic-locked, same-tx outbox. */
export interface RobotsPolicyRepository {
  save(policy: RobotsPolicy, tx?: unknown): Promise<void>;
  findByKey(key: string, tx?: unknown): Promise<RobotsPolicy | null>;
}
