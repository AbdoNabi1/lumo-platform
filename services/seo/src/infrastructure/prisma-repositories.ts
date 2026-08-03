import type { Database, TransactionClient } from "@platform/db";
import type { EventContext, OutboxWriter } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import type { Redirect } from "../domain/redirect";
import type { RedirectRepository, RobotsPolicyRepository, SeoProfileRepository, SitemapRepository } from "../domain/repositories";
import type { RobotsPolicy } from "../domain/robots-policy";
import type { SeoProfile } from "../domain/seo-profile";
import type { Sitemap } from "../domain/sitemap";
import { RedirectMapper, RobotsPolicyMapper, SeoProfileMapper, SitemapMapper } from "./mappers";

export interface PrismaSeoRepositoryDeps {
  readonly prisma: Database;
  readonly outbox: OutboxWriter<TransactionClient>;
  readonly context: EventContext;
  /** Tenant scope for every query (ADR-0008 §2) — injected by the composition root. */
  readonly tenantId: string;
}

function requireTx(tx: unknown): TransactionClient {
  if (tx === undefined || tx === null) throw new Error("SEO repository.save requires the unit of work's transaction client (ADR-0003).");
  return tx as TransactionClient;
}

/** Production `SeoProfileRepository` on the `seo` schema (optimistic locking + same-tx outbox). */
export class PrismaSeoProfileRepository implements SeoProfileRepository {
  constructor(private readonly deps: PrismaSeoRepositoryDeps) {}
  async save(profile: SeoProfile, tx?: unknown): Promise<void> {
    const client = requireTx(tx);
    const id = profile.id.toString();
    if (profile.version === 0) await client.seoProfile.create({ data: SeoProfileMapper.toRow(profile, this.deps.tenantId) });
    else {
      const updated = await client.seoProfile.updateMany({ where: { id, tenantId: this.deps.tenantId, version: profile.version }, data: { ...SeoProfileMapper.toUpdate(profile), version: { increment: 1 } } });
      if (updated.count === 0) throw new ConcurrencyError(`SeoProfile ${id} was modified concurrently (expected version ${profile.version})`);
    }
    await this.deps.outbox.write(profile.pullDomainEvents(), this.deps.context, client);
  }
  async findByTargetRef(targetRef: string, tx?: unknown): Promise<SeoProfile | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.seoProfile.findFirst({ where: { tenantId: this.deps.tenantId, targetRef } });
    return row === null ? null : SeoProfileMapper.toDomain(row);
  }
}

/** Production `RedirectRepository` on the `seo` schema (optimistic locking + same-tx outbox). */
export class PrismaRedirectRepository implements RedirectRepository {
  constructor(private readonly deps: PrismaSeoRepositoryDeps) {}
  async save(redirect: Redirect, tx?: unknown): Promise<void> {
    const client = requireTx(tx);
    const id = redirect.id.toString();
    if (redirect.version === 0) await client.redirect.create({ data: RedirectMapper.toRow(redirect, this.deps.tenantId) });
    else {
      const updated = await client.redirect.updateMany({ where: { id, tenantId: this.deps.tenantId, version: redirect.version }, data: { ...RedirectMapper.toUpdate(redirect), version: { increment: 1 } } });
      if (updated.count === 0) throw new ConcurrencyError(`Redirect ${id} was modified concurrently (expected version ${redirect.version})`);
    }
    await this.deps.outbox.write(redirect.pullDomainEvents(), this.deps.context, client);
  }
  async findByFromPath(fromPath: string, tx?: unknown): Promise<Redirect | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.redirect.findFirst({ where: { tenantId: this.deps.tenantId, fromPath } });
    return row === null ? null : RedirectMapper.toDomain(row);
  }
}

/** Production `SitemapRepository` on the `seo` schema (optimistic locking + same-tx outbox). */
export class PrismaSitemapRepository implements SitemapRepository {
  constructor(private readonly deps: PrismaSeoRepositoryDeps) {}
  async save(sitemap: Sitemap, tx?: unknown): Promise<void> {
    const client = requireTx(tx);
    const id = sitemap.id.toString();
    if (sitemap.version === 0) await client.sitemap.create({ data: SitemapMapper.toRow(sitemap, this.deps.tenantId) });
    else {
      const updated = await client.sitemap.updateMany({ where: { id, tenantId: this.deps.tenantId, version: sitemap.version }, data: { ...SitemapMapper.toUpdate(sitemap), version: { increment: 1 } } });
      if (updated.count === 0) throw new ConcurrencyError(`Sitemap ${id} was modified concurrently (expected version ${sitemap.version})`);
    }
    await this.deps.outbox.write(sitemap.pullDomainEvents(), this.deps.context, client);
  }
  async findByKey(key: string, tx?: unknown): Promise<Sitemap | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.sitemap.findFirst({ where: { tenantId: this.deps.tenantId, key } });
    return row === null ? null : SitemapMapper.toDomain(row);
  }
}

/** Production `RobotsPolicyRepository` on the `seo` schema (optimistic locking + same-tx outbox). */
export class PrismaRobotsPolicyRepository implements RobotsPolicyRepository {
  constructor(private readonly deps: PrismaSeoRepositoryDeps) {}
  async save(policy: RobotsPolicy, tx?: unknown): Promise<void> {
    const client = requireTx(tx);
    const id = policy.id.toString();
    if (policy.version === 0) await client.robotsPolicy.create({ data: RobotsPolicyMapper.toRow(policy, this.deps.tenantId) });
    else {
      const updated = await client.robotsPolicy.updateMany({ where: { id, tenantId: this.deps.tenantId, version: policy.version }, data: { ...RobotsPolicyMapper.toUpdate(policy), version: { increment: 1 } } });
      if (updated.count === 0) throw new ConcurrencyError(`RobotsPolicy ${id} was modified concurrently (expected version ${policy.version})`);
    }
    await this.deps.outbox.write(policy.pullDomainEvents(), this.deps.context, client);
  }
  async findByKey(key: string, tx?: unknown): Promise<RobotsPolicy | null> {
    const client = (tx as TransactionClient | undefined) ?? this.deps.prisma;
    const row = await client.robotsPolicy.findFirst({ where: { tenantId: this.deps.tenantId, key } });
    return row === null ? null : RobotsPolicyMapper.toDomain(row);
  }
}
