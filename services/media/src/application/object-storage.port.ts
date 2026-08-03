/**
 * Outbound port (hexagonal) for object storage. The Media Library NEVER stores files — it verifies existence and
 * issues download URLs through this port. The production adapter delegates to `@platform/storage`'s
 * `StorageService` (S3 signed URLs); tests use an in-memory stub.
 */
export interface ObjectStoragePort {
  /** Confirms the object exists in the storage bucket before an asset is registered against it. */
  objectExists(storageKey: string): Promise<boolean>;
  /** Issues a (signed) download URL for a stored object/variant. */
  downloadUrl(storageKey: string): Promise<string>;
}
