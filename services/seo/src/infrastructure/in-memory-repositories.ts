import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { Redirect } from "../domain/redirect";
import type { RedirectRepository, RobotsPolicyRepository, SeoProfileRepository, SitemapRepository } from "../domain/repositories";
import type { RobotsPolicy } from "../domain/robots-policy";
import type { SeoProfile } from "../domain/seo-profile";
import type { Sitemap } from "../domain/sitemap";

export interface InMemorySeoRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `SeoProfileRepository`. Writes events to the outbox on save; indexes by target ref. */
export class InMemorySeoProfileRepository implements SeoProfileRepository {
  private readonly store = new Map<string, SeoProfile>();
  constructor(private readonly deps: InMemorySeoRepositoryDeps) {}
  async save(profile: SeoProfile, tx?: unknown): Promise<void> {
    this.store.set(profile.targetRef, profile);
    await this.deps.outbox.write(profile.pullDomainEvents(), this.deps.context, tx);
  }
  async findByTargetRef(targetRef: string): Promise<SeoProfile | null> {
    return this.store.get(targetRef) ?? null;
  }
}

/** In-memory `RedirectRepository`. Writes events to the outbox on save; indexes by from-path. */
export class InMemoryRedirectRepository implements RedirectRepository {
  private readonly store = new Map<string, Redirect>();
  constructor(private readonly deps: InMemorySeoRepositoryDeps) {}
  async save(redirect: Redirect, tx?: unknown): Promise<void> {
    this.store.set(redirect.fromPath, redirect);
    await this.deps.outbox.write(redirect.pullDomainEvents(), this.deps.context, tx);
  }
  async findByFromPath(fromPath: string): Promise<Redirect | null> {
    return this.store.get(fromPath) ?? null;
  }
}

/** In-memory `SitemapRepository`. Writes events to the outbox on save; indexes by key. */
export class InMemorySitemapRepository implements SitemapRepository {
  private readonly store = new Map<string, Sitemap>();
  constructor(private readonly deps: InMemorySeoRepositoryDeps) {}
  async save(sitemap: Sitemap, tx?: unknown): Promise<void> {
    this.store.set(sitemap.key, sitemap);
    await this.deps.outbox.write(sitemap.pullDomainEvents(), this.deps.context, tx);
  }
  async findByKey(key: string): Promise<Sitemap | null> {
    return this.store.get(key) ?? null;
  }
}

/** In-memory `RobotsPolicyRepository`. Writes events to the outbox on save; indexes by key. */
export class InMemoryRobotsPolicyRepository implements RobotsPolicyRepository {
  private readonly store = new Map<string, RobotsPolicy>();
  constructor(private readonly deps: InMemorySeoRepositoryDeps) {}
  async save(policy: RobotsPolicy, tx?: unknown): Promise<void> {
    this.store.set(policy.key, policy);
    await this.deps.outbox.write(policy.pullDomainEvents(), this.deps.context, tx);
  }
  async findByKey(key: string): Promise<RobotsPolicy | null> {
    return this.store.get(key) ?? null;
  }
}
