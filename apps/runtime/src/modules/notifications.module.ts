import { NOTIFICATIONS_PUBLISHED_EVENTS } from "@platform/notifications";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Notifications bounded context as a runtime module (Sprint 4.12). Boot verification only — the provider
 * webhook/callback receiver + the outbound provider adapters (Email/SMS/Push/Webhook) are the worker/transport's
 * concern. It fails the boot if Notifications' prerequisites are missing (a Postgres URL — the notification
 * record is Postgres-backed) or if any of Notifications' published integration-event types violates the platform
 * `<context>.<aggregate>.<event>` contract. Notifications owns the delivery lifecycle only: it never sends
 * email/SMS/push or calls any external provider from the domain — delivery is only via outbound ports.
 */
export function notificationsModule(): RuntimeModule {
  return {
    name: "notifications",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("notifications requires DATABASE_URL (the notification record is Postgres-backed)");
      }
      const invalid = NOTIFICATIONS_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) {
        throw new Error(`notifications publishes invalid event type(s): ${invalid.join(", ")}`);
      }
    },
  };
}
