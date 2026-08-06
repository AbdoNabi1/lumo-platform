import { describe, expect, it, vi } from "vitest";
import type { RequestContext } from "@platform/http";
import { paymentsWebhookRoutes } from "./payments-webhook-routes";
import type { WiredAdmin } from "../composition";

/**
 * C2-2/C2-6: proves the route actually CALLS `verifyWebhook` (which had zero call sites
 * repository-wide before this fix) and gates `recordWebhook` on its result — not just that a route
 * now exists. Exercises `RouteDefinition.handle` directly with a spied `paymentsWebhook` seam, so no
 * real PSP is involved (nothing here builds or requires one).
 */

const context: RequestContext = {
  tenantId: "t-1",
  principal: { id: "public", kind: "customer", roles: [] },
  requestId: "req-1",
  correlationId: "req-1",
};

function fakeAdmin(
  verifyWebhook: ReturnType<typeof vi.fn>,
  recordWebhook: ReturnType<typeof vi.fn>,
): WiredAdmin {
  // Deliberately partial fixture (only `paymentsWebhook`) — needs the `unknown` hop since it has
  // no structural overlap with the full `WiredAdmin` composition root type.
  return { paymentsWebhook: { verifyWebhook, recordWebhook } } as unknown as WiredAdmin;
}

const body = {
  paymentIntentId: "pi-1",
  provider: "stripe",
  eventId: "evt-1",
  kind: "captured",
  signature: "sig-abc",
};

describe("payments webhook route (C2-2/C2-6)", () => {
  it("calls verifyWebhook with the payload + signature BEFORE recording, and records on success", async () => {
    const verifyWebhook = vi.fn().mockResolvedValue(true);
    const recordWebhook = vi.fn().mockResolvedValue({
      status: 200,
      body: { paymentIntentId: "pi-1", status: "captured", duplicate: false },
    });
    const [route] = paymentsWebhookRoutes(fakeAdmin(verifyWebhook, recordWebhook));

    const res = await route!.handle({ body, params: {}, query: {}, context });

    expect(verifyWebhook).toHaveBeenCalledTimes(1);
    const [payloadArg, signatureArg] = verifyWebhook.mock.calls[0]!;
    expect(signatureArg).toBe("sig-abc");
    expect(payloadArg).toBeInstanceOf(Uint8Array);
    expect(JSON.parse(new TextDecoder().decode(payloadArg as Uint8Array))).toEqual({
      paymentIntentId: "pi-1",
      provider: "stripe",
      eventId: "evt-1",
      kind: "captured",
    });

    expect(recordWebhook).toHaveBeenCalledWith({
      paymentIntentId: "pi-1",
      provider: "stripe",
      eventId: "evt-1",
      kind: "captured",
    });
    expect(res.status).toBe(200);
  });

  it("rejects with 401 and NEVER calls recordWebhook when verifyWebhook returns false", async () => {
    const verifyWebhook = vi.fn().mockResolvedValue(false);
    const recordWebhook = vi.fn();
    const [route] = paymentsWebhookRoutes(fakeAdmin(verifyWebhook, recordWebhook));

    const res = await route!.handle({
      body: { ...body, signature: "bad-sig" },
      params: {},
      query: {},
      context,
    });

    expect(res.status).toBe(401);
    expect(recordWebhook).not.toHaveBeenCalled();
  });

  it("is declared public — a PSP webhook carries no admin Bearer token to check", () => {
    const [route] = paymentsWebhookRoutes(fakeAdmin(vi.fn(), vi.fn()));
    expect(route!.public).toBe(true);
  });
});
