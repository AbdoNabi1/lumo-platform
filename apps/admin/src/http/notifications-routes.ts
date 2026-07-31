import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const createNotificationBody = z.object({
  idempotencyKey: z.string().min(1),
  sourceRef: z.string().min(1),
  recipientRef: z.string().min(1),
  channels: z.array(z.string().min(1)).min(1),
  templateId: z.string().min(1),
  bodyPattern: z.string().min(1),
  subjectPattern: z.string().min(1).optional(),
  variables: z.record(z.string()),
  maxAttempts: z.number().int().positive(),
  expiresAt: z.coerce.date().optional(),
});
const notificationIdParams = z.object({ notificationId: z.string().min(1) });
const advanceBody = z.object({ toStatus: z.string().min(1) });
const callbackBody = z.object({
  provider: z.string().min(1),
  callbackId: z.string().min(1),
  kind: z.string().min(1),
});

/**
 * The Notifications admin HTTP surface (Sprint 4.12 — Notifications' first HTTP transport, per
 * `SPRINT_4_12_NOTIFICATIONS_CORE_REPORT.md` §2: "NotificationsController +
 * NotificationsAdminController + notifications-routes (6 versioned zod routes under
 * /notifications: create / queue / send / retry / transitions / callback)"). Pure delegation —
 * zod validates the boundary, the facade authorizes + audits (AdminGuard), the context owns all
 * behavior.
 */
export function notificationsRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/notifications",
      version: 1,
      permission: "notifications:create",
      idempotent: true,
      summary: "Open a notification for delivery (idempotent by idempotencyKey)",
      schema: { body: createNotificationBody },
      handle: ({ body, context }) => admin.notifications.create(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/notifications/:notificationId/queue",
      version: 1,
      permission: "notifications:queue",
      idempotent: true,
      summary: "Queue a created notification for delivery",
      schema: { params: notificationIdParams },
      handle: ({ params, context }) => admin.notifications.queue(context.principal, params),
    }),
    defineRoute({
      method: "POST",
      path: "/notifications/:notificationId/send",
      version: 1,
      permission: "notifications:send",
      summary: "Send via the notification's current channel's provider port",
      schema: { params: notificationIdParams },
      handle: ({ params, context }) => admin.notifications.send(context.principal, params),
    }),
    defineRoute({
      method: "POST",
      path: "/notifications/:notificationId/retry",
      version: 1,
      permission: "notifications:retry",
      idempotent: true,
      summary: "Retry a failed notification per its delivery policy",
      schema: { params: notificationIdParams },
      handle: ({ params, context }) => admin.notifications.retry(context.principal, params),
    }),
    defineRoute({
      method: "POST",
      path: "/notifications/:notificationId/transitions",
      version: 1,
      permission: "notifications:advance",
      idempotent: true,
      summary: "Advance a notification to any status its current status's transition table allows",
      schema: { params: notificationIdParams, body: advanceBody },
      handle: ({ params, body, context }) =>
        admin.notifications.advance(context.principal, {
          notificationId: params.notificationId,
          toStatus: body.toStatus as Parameters<typeof admin.notifications.advance>[1]["toStatus"],
        }),
    }),
    defineRoute({
      method: "POST",
      path: "/notifications/:notificationId/callback",
      version: 1,
      permission: "notifications:callback",
      summary: "Record a provider callback (replay-safe)",
      schema: { params: notificationIdParams, body: callbackBody },
      handle: ({ params, body, context }) =>
        admin.notifications.callback(context.principal, {
          notificationId: params.notificationId,
          ...body,
        }),
    }),
  ] as readonly RouteDefinition[];
}
