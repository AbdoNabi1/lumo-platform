import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const notificationIdParams = z.object({ notificationId: z.string().min(1) });
const createBody = z.object({
  idempotencyKey: z.string().min(1),
  sourceRef: z.string().min(1),
  recipient: z.object({ recipientRef: z.string().min(1), destinationRef: z.string().min(1).optional() }),
  channels: z.array(z.enum(["email", "sms", "push", "webhook", "in_app"])).min(1),
  template: z.object({
    templateKey: z.string().min(1),
    bodyTemplate: z.string().min(1),
    locale: z.string().min(1).optional(),
    subjectTemplate: z.string().optional(),
  }),
  variables: z.record(z.string(), z.string()).optional(),
  policy: z
    .object({
      maxAttempts: z.number().int().positive().optional(),
      backoffBaseMs: z.number().int().nonnegative().optional(),
      maxBackoffMs: z.number().int().nonnegative().optional(),
      expiresAt: z.string().datetime().optional(),
    })
    .optional(),
});
const advanceBody = z.object({ to: z.string().min(1) });
const callbackBody = z.object({
  provider: z.string().min(1),
  callbackId: z.string().min(1),
  kind: z.string().min(1),
  detail: z.string().optional(),
});

const nid = "/notifications/:notificationId";

/**
 * The v1 admin HTTP surface for Notifications (Sprint 4.12): create a notification (idempotent), queue it, send
 * it through the channel's provider port, retry a failed one (policy/backoff/dead-letter), advance
 * (cancel/expire), and record a provider callback (replay-safe). Pure delegation to the notifications facade —
 * zod validates the boundary, the facade authorizes + audits (AdminGuard). Notifications owns the delivery
 * lifecycle only; it sends nothing itself — external delivery happens only through outbound provider ports.
 */
export function notificationsRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/notifications",
      version: 1,
      permission: "notifications:create",
      idempotent: true,
      summary: "Create a notification (idempotent by idempotencyKey)",
      schema: { body: createBody },
      handle: ({ body, context }) => admin.notifications.create(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: `${nid}/queue`,
      version: 1,
      permission: "notifications:queue",
      idempotent: true,
      summary: "Queue a created/retrying notification for delivery",
      schema: { params: notificationIdParams },
      handle: ({ params, context }) => admin.notifications.queue(context.principal, { notificationId: params.notificationId }),
    }),
    defineRoute({
      method: "POST",
      path: `${nid}/send`,
      version: 1,
      permission: "notifications:send",
      idempotent: true,
      summary: "Send a queued notification through its channel's provider port (retry-safe)",
      schema: { params: notificationIdParams },
      handle: ({ params, context }) => admin.notifications.send(context.principal, { notificationId: params.notificationId }),
    }),
    defineRoute({
      method: "POST",
      path: `${nid}/retry`,
      version: 1,
      permission: "notifications:retry",
      summary: "Apply the retry policy to a failed notification (fallback channel / dead-letter / expire)",
      schema: { params: notificationIdParams },
      handle: ({ params, context }) => admin.notifications.retry(context.principal, { notificationId: params.notificationId }),
    }),
    defineRoute({
      method: "POST",
      path: `${nid}/transitions`,
      version: 1,
      permission: "notifications:transition",
      summary: "Advance the notification to a terminal status (cancel / expire)",
      schema: { params: notificationIdParams, body: advanceBody },
      handle: ({ params, body, context }) =>
        admin.notifications.advance(context.principal, { notificationId: params.notificationId, to: body.to }),
    }),
    defineRoute({
      method: "POST",
      path: `${nid}/callback`,
      version: 1,
      permission: "notifications:callback",
      summary: "Record a provider delivery callback (replay-safe / idempotent)",
      schema: { params: notificationIdParams, body: callbackBody },
      handle: ({ params, body, context }) =>
        admin.notifications.callback(context.principal, { notificationId: params.notificationId, ...body }),
    }),
  ] as readonly RouteDefinition[];
}
