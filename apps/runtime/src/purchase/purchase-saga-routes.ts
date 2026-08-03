import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import { runPurchaseSaga, startPurchase } from "@platform/temporal";
import { BusinessRuleError } from "@platform/utils";
import type { PurchaseSagaTrigger } from "../composition";
import { wireSynchronousCapture } from "../purchase-saga-activities";

const submitBody = z.object({
  checkoutSessionId: z.string().min(1),
  cartRef: z.string().min(1),
  customerRef: z.string().min(1),
  pspToken: z.string().min(1),
});

export interface PurchaseSagaRoutesDeps {
  readonly tenantId: string;
  /** Mirrors `RuntimeConfig.TEMPORAL_ADDRESS` — undefined ⇒ no Temporal server configured. */
  readonly temporalAddress: string | undefined;
  readonly trigger: PurchaseSagaTrigger;
}

/**
 * HTTP trigger for the ADR-0012 purchase saga (Integration Sprint — Customer Purchase Flow,
 * "honest next piece" #1: nothing ever called `startPurchase`). The saga must start once a
 * FULLY-recalculated checkout session is ready — not off a `cart.checked_out` consumer, which
 * fires before Checkout's own address/tax/shipping/payment assembly even happens. Mounted as an
 * `extraRoutes` entry on the Runtime Gateway's single HTTP server (`http-api.module.ts`), the same
 * pattern `trackingReadRoutes` already uses — no second server, same guard/rate-limit/tenant
 * pipeline every route runs through.
 *
 * Wires `@platform/temporal`'s `startPurchase` (previously a dead producer — exported, documented
 * "used by the checkout controller/consumer composition", never actually called) when a Temporal
 * server is configured: the saga then runs durably and capture truth arrives via the
 * `paymentCapturedSignal` a PSP webhook would feed. No Temporal deployment has ever been reachable
 * in this environment (standing constraint recorded since Sprint 2.2.5, restated in
 * `purchase-saga.module.ts`), so this falls back to running the SAME deterministic core
 * (`runPurchaseSaga`) in-process and synchronously. That fallback is real code, not a fake: no live
 * PSP webhook receiver exists either (`buildPurchaseSagaTrigger`'s doc), so `wireSynchronousCapture`
 * calls the real `CapturePayment` use case directly with the caller-supplied PSP token instead of
 * awaiting an async signal — same use case either path would eventually reach, only the signal
 * source differs.
 */
export function purchaseSagaRoutes(deps: PurchaseSagaRoutesDeps): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/purchase-saga/submit",
      version: 1,
      permission: "checkout:submit",
      idempotent: true,
      summary: "Start the purchase saga (ADR-0012) for a fully-recalculated checkout session",
      schema: { body: submitBody },
      handle: async ({ body }) => {
        const input = {
          tenantId: deps.tenantId,
          checkoutSessionId: body.checkoutSessionId,
          cartRef: body.cartRef,
          customerRef: body.customerRef,
        };

        if (deps.temporalAddress !== undefined) {
          const { workflowId } = await startPurchase(deps.temporalAddress, input);
          return { status: 202, body: { status: "started", workflowId } };
        }

        const { activities, awaitCapture } = wireSynchronousCapture(
          deps.trigger.activities,
          deps.trigger.capturePayment,
          body.pspToken,
        );
        const outcome = await runPurchaseSaga(activities, input, awaitCapture);
        if (outcome.status === "failed") {
          throw new BusinessRuleError(`purchase saga failed: ${outcome.reason}`, {
            context: { checkoutSessionId: body.checkoutSessionId, reason: outcome.reason },
          });
        }
        return { status: 200, body: { status: "completed", orderRef: outcome.orderRef } };
      },
    }),
  ] as readonly RouteDefinition[];
}
