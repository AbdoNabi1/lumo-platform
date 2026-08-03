export { wirePlatformConsole } from "./composition";
export type { WiredPlatformConsole } from "./composition";
export { PlatformConsoleController } from "./interfaces/platform-console.controller";
export type { ControllerResponse } from "./interfaces/platform-console.controller";
export { PlatformKpis } from "./read-model/platform-kpis";
export type { PlatformKpiSnapshot } from "./read-model/platform-kpis";
export { PlatformConsoleProjection } from "./read-model/projection";
export type { ProjectedEvent } from "./read-model/projection";
/** The integration events the Platform Console consumes (read-model projection; publishes none). */
export const PLATFORM_CONSOLE_CONSUMED_EVENTS = [
  "tenancy.tenant.created",
  "tenancy.tenant.suspended",
  "tenancy.tenant.activated",
  "licensing.subscription.started",
  "licensing.subscription.activated",
  "licensing.subscription.cancelled",
  "licensing.invoice.paid",
  "platform.usage.recorded",
] as const;
