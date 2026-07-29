/**
 * @platform/usage — the canonical, Licensing-agnostic usage-metering contract (ADR-0018 addendum §C).
 * Any bounded context emits `platform.usage.recorded`; Licensing/Billing/Analytics/AI consume it. No producer
 * knows any consumer.
 */
export { USAGE_RESOURCES, isRegisteredResource } from "./usage-resource";
export type { UsageResource } from "./usage-resource";
