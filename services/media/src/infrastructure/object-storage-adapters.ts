import type { StorageService } from "@platform/storage";
import type { ObjectStoragePort } from "../application/object-storage.port";

/** Production `ObjectStoragePort` — delegates to a `@platform/storage` `StorageService` (never proxies bytes). */
export class StorageServiceObjectStorage implements ObjectStoragePort {
  constructor(private readonly storage: StorageService) {}

  objectExists(storageKey: string): Promise<boolean> {
    return this.storage.objectExists(storageKey);
  }

  downloadUrl(storageKey: string): Promise<string> {
    return this.storage.getSignedDownloadUrl(storageKey);
  }
}

/** In-memory `ObjectStoragePort` for tests/dev — a seeded set of "existing" keys. */
export class InMemoryObjectStorage implements ObjectStoragePort {
  private readonly keys: Set<string>;

  constructor(existingKeys: readonly string[] = []) {
    this.keys = new Set(existingKeys);
  }

  /** Test/dev helper: mark a key as present (as if a client finished a signed upload). */
  seed(storageKey: string): void {
    this.keys.add(storageKey);
  }

  async objectExists(storageKey: string): Promise<boolean> {
    return this.keys.has(storageKey);
  }

  async downloadUrl(storageKey: string): Promise<string> {
    return `memory://media/${storageKey}`;
  }
}
