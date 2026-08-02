import type { ObjectStoragePort } from "../application/object-storage.port";

/** Offline in-memory stub — always reports objects as existing. Production swaps this for `StorageServiceObjectStorage`. */
export class InMemoryObjectStorage implements ObjectStoragePort {
  async exists(): Promise<boolean> {
    return true;
  }

  async getDownloadUrl(storageKey: string): Promise<string> {
    return `https://storage.local/${storageKey}`;
  }
}

/**
 * Production adapter onto `@platform/storage` — reuses the object-storage client (S3-compatible),
 * never duplicates the client itself. Wiring the real signed-URL/HEAD-existence check is a later
 * runtime milestone (deferred, same as every other cross-context provider adapter this sprint).
 */
export class StorageServiceObjectStorage implements ObjectStoragePort {
  async exists(): Promise<boolean> {
    throw new Error("StorageServiceObjectStorage is not wired in this environment yet");
  }

  async getDownloadUrl(): Promise<string> {
    throw new Error("StorageServiceObjectStorage is not wired in this environment yet");
  }
}
