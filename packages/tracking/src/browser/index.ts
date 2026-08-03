// Area barrel. Extracted from the package barrel when it crossed the FF-CX-01 600-line budget:
// grouping exports by area keeps each list readable and makes the package barrel a table of
// contents rather than a wall. export * is safe here because FF-API-01 now resolves star
// re-exports through the TypeScript compiler, so every symbol behind this line is individually
// guarded (it was not, under the old regex extractor).
// --- Browser SDK (P5.5 / M7) — the sole producer of behavioral events -----
export type {
  BrowserEnvironment,
  ClockPort,
  StoragePort,
  PagePort,
  PageInfo,
  IdPort,
  TransportPort,
  TransportResult,
  LifecyclePort,
  SchedulerPort,
} from "./environment";
export { safeStorage, memoryStorage } from "./environment";
export type { SessionState } from "./state";
export {
  STATE_KEYS,
  SESSION_IDLE_MS,
  MAX_QUEUED_EVENTS,
  DEFAULT_DEVICE_ID_TTL_MS,
  DENIED_CONSENT,
  resolveSession,
  resolveDeviceId,
  nextPageSequence,
  captureClickIds,
  readClickIds,
  readConsent,
  writeConsent,
  readQueue,
  writeQueue,
} from "./state";
export type {
  TrackingClient,
  TrackingClientConfig,
  TrackEventInput,
  FlushResult,
} from "./sdk";
export { createTrackingClient } from "./sdk";
export type { SdkHealthStatus, SdkHealth, SdkCounters, SdkDiagnostics } from "./diagnostics";
export { deriveSdkHealth } from "./diagnostics";

// --- Browser SDK: the real installation (M7) -------------------------------
export type {
  MinimalStorage,
  MinimalEventTarget,
  MinimalHistory,
  MinimalLocation,
  MinimalWindow,
  MinimalDocument,
  MinimalNavigator,
  MinimalFetch,
  MinimalIdbRequest,
  MinimalIdbObjectStore,
  MinimalIdbTransaction,
  MinimalIdbDatabase,
  MinimalIdbOpenRequest,
  MinimalIndexedDb,
  BrowserGlobals,
  OfflineStorePort,
  InstallOptions,
} from "./install";
export {
  createIndexedDbStore,
  withOfflineOverflow,
  recoverOfflineQueue,
  createBeaconTransport,
  install,
  BrowserSdk,
} from "./install";
