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
  AddVariant,
  ArchiveAsset,
  CreateFolder,
  OrganizeAsset,
  RecordUsage,
  RegisterMediaAsset,
  type MediaLibraryDeps,
} from "./application/media-library.use-cases";
import type { ObjectStoragePort } from "./application/object-storage.port";
import type { FolderRepository, MediaAssetRepository } from "./domain/library-repositories";
import { InMemoryFolderRepository, InMemoryMediaAssetRepository } from "./infrastructure/in-memory-library-repositories";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { MediaLibraryEventTranslator, MEDIA_LIBRARY_PUBLISHED_EVENTS } from "./infrastructure/media-library-event-translator";
import { InMemoryObjectStorage } from "./infrastructure/object-storage-adapters";
import { PrismaFolderRepository, PrismaMediaAssetRepository } from "./infrastructure/prisma-library-repositories";
import { MediaLibraryController } from "./interfaces/media-library.controller";

export interface MediaLibraryWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Object storage port (reuses `@platform/storage`). Defaults to an in-memory stub for dev/tests. */
  readonly storage?: ObjectStoragePort;
  /** Production persistence (Phase 6 / G-39). Present ⇒ Prisma slice; absent ⇒ in-memory. */
  readonly prisma?: Database;
  readonly tenantId?: string;
}

export interface WiredMediaLibrary {
  readonly library: MediaLibraryController;
  readonly storage: ObjectStoragePort;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

function buildController(folders: FolderRepository, assets: MediaAssetRepository, storage: ObjectStoragePort, unitOfWork: TransactionalUnitOfWork<unknown>, deps: MediaLibraryWiringDeps): MediaLibraryController {
  const base: MediaLibraryDeps = { folders, assets, storage, unitOfWork, idGenerator: deps.idGenerator, clock: deps.clock };
  return new MediaLibraryController({
    createFolder: new CreateFolder(base),
    registerMediaAsset: new RegisterMediaAsset(base),
    organizeAsset: new OrganizeAsset(base),
    addVariant: new AddVariant(base),
    recordUsage: new RecordUsage(base),
    archiveAsset: new ArchiveAsset(base),
  });
}

/** Composition root for the Media Library. Prisma slice when `prisma` is present; else in-memory. */
export function wireMediaLibrary(deps: MediaLibraryWiringDeps): WiredMediaLibrary {
  const storage = deps.storage ?? new InMemoryObjectStorage();

  if (deps.prisma !== undefined) {
    const tenantId = deps.tenantId;
    if (tenantId === undefined) throw new Error("wireMediaLibrary: tenantId is required when prisma is provided (ADR-0008).");
    const outbox = new OutboxWriter({ store: new PrismaOutboxStore(deps.prisma), translator: new MediaLibraryEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "media" });
    const context = rootEventContext(deps.idGenerator, tenantId);
    const folders = new PrismaFolderRepository({ prisma: deps.prisma, outbox, context, tenantId });
    const assets = new PrismaMediaAssetRepository({ prisma: deps.prisma, outbox, context, tenantId });
    return { library: buildController(folders, assets, storage, new PrismaUnitOfWork(deps.prisma), deps), storage, drainOutbox: async () => 0, deliveredEventTypes: [] };
  }

  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({ store: outboxStore, translator: new MediaLibraryEventTranslator(), serializer: deps.serializer, clock: deps.clock, producer: "media" });
  const context = rootEventContext(deps.idGenerator);
  const folders = new InMemoryFolderRepository({ outbox: outboxWriter, context });
  const assets = new InMemoryMediaAssetRepository({ outbox: outboxWriter, context });
  const controller = buildController(folders, assets, storage, new InMemoryUnitOfWork(), deps);

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const type of MEDIA_LIBRARY_PUBLISHED_EVENTS) bus.subscribe(`${type}.v1`, sink);
  const relay = new OutboxRelay({ store: outboxStore, publisher: new InMemoryEventPublisher(bus), clock: deps.clock });

  return { library: controller, storage, drainOutbox: () => relay.drainOnce(), deliveredEventTypes: delivered };
}
