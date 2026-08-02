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
  ArchiveFolder,
  ArchiveMediaAsset,
  CreateFolder,
  GetDownloadUrl,
  RegisterMediaAsset,
} from "./application/media-library.use-cases";
import type { ObjectStoragePort } from "./application/object-storage.port";
import {
  InMemoryFolderRepository,
  InMemoryMediaAssetRepository,
} from "./infrastructure/in-memory-library-repositories";
import { InMemoryObjectStorage } from "./infrastructure/object-storage-adapters";
import {
  MEDIA_LIBRARY_PUBLISHED_EVENTS,
  MediaLibraryEventTranslator,
} from "./infrastructure/media-library-event-translator";
import { InMemoryUnitOfWork } from "./infrastructure/in-memory-unit-of-work";
import { MediaLibraryController } from "./interfaces/media-library.controller";

export interface MediaLibraryWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  readonly objectStorage?: ObjectStoragePort;
}

export interface WiredMediaLibrary {
  readonly mediaLibrary: MediaLibraryController;
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/**
 * Composition root for the Media Library extension (Sprint 5.4) — a separate wiring function from
 * `wireMedia` (the Phase-1 Asset slice), matching the dirty tree's own additive split; neither
 * touches the other's persistence or outbox.
 */
export function wireMediaLibrary(deps: MediaLibraryWiringDeps): WiredMediaLibrary {
  const outboxStore = new InMemoryOutboxStore();
  const outboxWriter = new OutboxWriter({
    store: outboxStore,
    translator: new MediaLibraryEventTranslator(),
    serializer: deps.serializer,
    clock: deps.clock,
    producer: "media",
  });
  const context = rootEventContext(deps.idGenerator);

  const folders = new InMemoryFolderRepository({ outbox: outboxWriter, context });
  const mediaAssets = new InMemoryMediaAssetRepository({ outbox: outboxWriter, context });
  const unitOfWork = new InMemoryUnitOfWork();
  const objectStorage = deps.objectStorage ?? new InMemoryObjectStorage();
  const libraryDeps = {
    folders,
    mediaAssets,
    unitOfWork,
    idGenerator: deps.idGenerator,
    clock: deps.clock,
  };

  const controller = new MediaLibraryController({
    createFolder: new CreateFolder(libraryDeps),
    archiveFolder: new ArchiveFolder(libraryDeps),
    registerMediaAsset: new RegisterMediaAsset({ ...libraryDeps, objectStorage }),
    archiveMediaAsset: new ArchiveMediaAsset(libraryDeps),
    getDownloadUrl: new GetDownloadUrl({ ...libraryDeps, objectStorage }),
  });

  const bus = new InMemoryEventBus();
  const delivered: string[] = [];
  const sink: Subscriber = async (record) => {
    delivered.push(record.headers.type ?? record.topic);
  };
  for (const eventType of MEDIA_LIBRARY_PUBLISHED_EVENTS) {
    bus.subscribe(`${eventType}.v1`, sink);
  }

  const relay = new OutboxRelay({
    store: outboxStore,
    publisher: new InMemoryEventPublisher(bus),
    clock: deps.clock,
  });

  return {
    mediaLibrary: controller,
    drainOutbox: () => relay.drainOnce(),
    deliveredEventTypes: delivered,
  };
}
