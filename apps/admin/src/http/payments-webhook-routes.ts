import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const webhookBody = z.object({
  paymentIntentId: z.string().min(1),
  provider: z.string().min(1),
  eventId: z.string().min(1),
  kind: z.string().min(1),
  /**
   * PSP signature proof. Real webhook signature schemes (Stripe-Signature etc.) carry this in a
   * request HEADER over the raw, unparsed body — `RouteDefinition.handle`
   * (`packages/http/src/route.ts`) only ever receives the already zod-parsed body; no route in this
   * codebase reads a raw header or raw bytes, and adding that capability would touch the transport
   * for every route, not just this one. Carrying it as a body field is the smallest change that
   * makes `verifyWebhook` actually get called; raw-body/header capture is separate, larger work
   * (belongs with a real PSP adapter, C2-2 — the current `InMemoryPaymentProvider.verifyWebhook`
   * stub does not inspect its arguments either, so this is not a regression against what exists).
   */
  signature: z.string().min(1),
});

/**
 * PSP webhook ingress (C2-2/C2-6 — closes "`verifyWebhook` has zero call sites, no route exists").
 * `public: true`: a PSP presents no admin Bearer token, so this route cannot go through `AdminGuard`
 * the way every other Payments action does (`payments-routes.ts`) — its authentication IS
 * `paymentProvider.verifyWebhook`, checked explicitly below before anything is recorded. Reuses the
 * EXISTING `RecordWebhook` use case verbatim via `admin.paymentsWebhook.recordWebhook` — no new
 * business logic — and does not introduce a real PSP: `admin.paymentsWebhook.verifyWebhook` still
 * answers through the offline `InMemoryPaymentProvider` stub in every environment that has not been
 * given a real one.
 */
export function paymentsWebhookRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/payments/webhook",
      version: 1,
      permission: "payments:record_webhook",
      public: true,
      summary: "PSP webhook ingress (signature-verified, not staff-authenticated)",
      schema: { body: webhookBody },
      handle: async ({ body }) => {
        const payload = new TextEncoder().encode(
          JSON.stringify({
            paymentIntentId: body.paymentIntentId,
            provider: body.provider,
            eventId: body.eventId,
            kind: body.kind,
          }),
        );
        const verified = await admin.paymentsWebhook.verifyWebhook(payload, body.signature);
        if (!verified) {
          return {
            status: 401,
            body: { code: "UNAUTHORIZED", message: "Webhook signature verification failed" },
          };
        }
        return admin.paymentsWebhook.recordWebhook({
          paymentIntentId: body.paymentIntentId,
          provider: body.provider,
          eventId: body.eventId,
          kind: body.kind,
        });
      },
    }),
  ] as readonly RouteDefinition[];
}
