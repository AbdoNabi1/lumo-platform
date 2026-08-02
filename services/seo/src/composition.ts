import type { Clock, IdGenerator } from "@platform/contracts";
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
import {
  CreateRedirect,
  CreateSitemap,
  RegenerateSitemap,
  SetRobotsPolicy,
  SetSeoProfile,
} from "./application/seo.use-cases";
import {
  InMemoryRedirectRepository,
  InMemoryRobotsPolicyRepository,
  InMemorySeoProfileRepository,
  InMemorySitemapRepository,
} from "./infrastructure/in-memory-repositories";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { SEO_PUBLISHED_EVENTS, SeoEventTranslator } from "./infrastructure/seo-event-translator";
import { SeoController } from "./interfaces/seo.controller";

export interface SeoWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
}

export interface WiredSeo {
  readonly seo: SeoController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/** Composition root for the SEO context — wires the slice with in-memory adapters. */
export function wireSeo(deps: SeoWiringDeps): WiredSeo {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new SeoEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "seo",
  });
  const context = rootEventContext(deps.idGenerator);

  const profiles = new InMemorySeoProfileRepository({ outbox: outboxWriter, context });
  const redirects = new InMemoryRedirectRepository({ outbox: outboxWriter, context });
  const sitemaps = new InMemorySitemapRepository({ outbox: outboxWriter, context });
  const robotsPolicies = new InMemoryRobotsPolicyRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();
  const seoDeps = {
    profiles,
    redirects,
    sitemaps,
    robotsPolicies,
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
  };

  const controller = new SeoController({
    setSeoProfile: new SetSeoProfile(seoDeps),
    createRedirect: new CreateRedirect(seoDeps),
    createSitemap: new CreateSitemap(seoDeps),
    regenerateSitemap: new RegenerateSitemap(seoDeps),
    setRobotsPolicy: new SetRobotsPolicy(seoDeps),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const eventType of SEO_PUBLISHED_EVENTS) {
    bus.subscribe(`${eventType}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    seo: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
