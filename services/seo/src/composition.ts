import type { Clock, IdGenerator } from "@platform/contracts";
import { PrismaOutboxStore, PrismaUnitOfWork, type Database } from "@platform/db";
import type { EventSerializer } from "@platform/domain-events";
import {
  InMemoryEventBus,
  InMemoryEventPublisher,
  InMemoryOutboxStore,
  OutboxRelay,
  OutboxWriter,
  rootEventContext,
  type Subscriber,
} from "@platform/messaging";
import type { TransactionalUnitOfWork } from "@platform/repository";
import {
  CreateRedirect,
  CreateSeoProfile,
  GenerateSitemap,
  UpdateRedirect,
  UpdateRobotsPolicy,
  UpdateSeoProfile,
  type SeoDeps,
} from "./application/seo.use-cases";
import type { RedirectRepository, RobotsPolicyRepository, SeoProfileRepository, SitemapRepository } from "./domain/repositories";
import {
  InMemoryRedirectRepository,
  InMemoryRobotsPolicyRepository,
  InMemorySeoProfileRepository,
  InMemorySitemapRepository,
} from "./infrastructure/in-memory-repositories";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import {
  PrismaRedirectRepository,
  PrismaRobotsPolicyRepository,
  PrismaSeoProfileRepository,
  PrismaSitemapRepository,
} from "./infrastructure/prisma-repositories";
import { SeoEventTranslator, SEO_PUBLISHED_EVENTS } from "./infrastructure/seo-event-translator";
import { SeoController } from "./interfaces/seo.controller";

export interface SeoWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Production persistence (Phase 6 / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredSeo {
  readonly seo: SeoController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

interface SeoRepos {
  readonly profiles: SeoProfileRepository;
  readonly redirects: RedirectRepository;
  readonly sitemaps: SitemapRepository;
  readonly robots: RobotsPolicyRepository;
}

function buildController(repos: SeoRepos, unitOfWork: TransactionalUnitOfWork<unknown>, deps: SeoWiringDeps): SeoController {
  const base: SeoDeps = { ...repos, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };
  return new SeoController({
    createSeoProfile: new CreateSeoProfile(base),
    updateSeoProfile: new UpdateSeoProfile(base),
    createRedirect: new CreateRedirect(base),
    updateRedirect: new UpdateRedirect(base),
    generateSitemap: new GenerateSitemap(base),
    updateRobotsPolicy: new UpdateRobotsPolicy(base),
  });
}

/** Composition root for the SEO context. Prisma slice when `prisma` is present; else in-memory. */
export function wireSeo(deps: SeoWiringDeps): WiredSeo {
  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) throw new Error("wireSeo: tenantId is required when prisma is provided (ADR-0008).");
    const outbox = new OutboxWriter({ store: new PrismaOutboxStore(deps.prisma), translator: new SeoEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "seo" });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const repos: SeoRepos = {
      profiles: new PrismaSeoProfileRepository({ prisma: deps.prisma, outbox, context, tenantId }),
      redirects: new PrismaRedirectRepository({ prisma: deps.prisma, outbox, context, tenantId }),
      sitemaps: new PrismaSitemapRepository({ prisma: deps.prisma, outbox, context, tenantId }),
      robots: new PrismaRobotsPolicyRepository({ prisma: deps.prisma, outbox, context, tenantId }),
    };
    return { seo: buildController(repos, new PrismaUnitOfWork(deps.prisma), deps), drainOutbox: async () => 0, deliveredEventTypes: [] };
  }

  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({ store: outboxStore, translator: new SeoEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "seo" });
  const context = rootEventContext(deps.idGenerator);
  const repos: SeoRepos = {
    profiles: new InMemorySeoProfileRepository({ outbox: outboxWriter, context }),
    redirects: new InMemoryRedirectRepository({ outbox: outboxWriter, context }),
    sitemaps: new InMemorySitemapRepository({ outbox: outboxWriter, context }),
    robots: new InMemoryRobotsPolicyRepository({ outbox: outboxWriter, context }),
  };
  const controller = buildController(repos, new InMemoryUnitOfWork(), deps);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of SEO_PUBLISHED_EVENTS) bus.subscribe(`${type}.v1`, sink);
  const relay = new OutboxRelay({ store: outboxStore, publisher: new InMemoryEventPublisher(bus), clock: deps.clock });

  return { seo: controller, drainOutbox: () => relay.drainOnce(), deliveredEventTypes: delivered };
}
