import { afterEach, describe, expect, it, vi } from "vitest";
import { startPurchase } from "@platform/temporal";
import type { RequestContext } from "@platform/http";
import { BusinessRuleError } from "@platform/utils";
import { purchaseSagaRoutes } from "./purchase-saga-routes";
import { seedReadyCheckout, wireAll } from "./purchase-saga-test-fixture";

vi.mock("@platform/temporal", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@platform/temporal")>();
  return { ...actual, startPurchase: vi.fn() };
});

afterEach(() => {
  vi.mocked(startPurchase).mockReset();
});

const context: RequestContext = {
  tenantId: "tenant-1",
  principal: { id: "customer-1", kind: "customer", roles: [] },
  requestId: "req-1",
  correlationId: "corr-1",
};

describe("purchaseSagaRoutes", () => {
  it("defines exactly one POST /purchase-saga/submit v1 route requiring checkout:submit", () => {
    const app = wireAll();
    const [route] = purchaseSagaRoutes({
      tenantId: "tenant-1",
      temporalAddress: undefined,
      trigger: { activities: app.activities, capturePayment: app.payments.activities.capturePayment },
    });
    expect(route?.method).toBe("POST");
    expect(route?.path).toBe("/purchase-saga/submit");
    expect(route?.version).toBe(1);
    expect(route?.permission).toBe("checkout:submit");
  });

  it("when TEMPORAL_ADDRESS is configured, starts a durable workflow instead of running in-process", async () => {
    const app = wireAll();
    vi.mocked(startPurchase).mockResolvedValueOnce({ workflowId: "purchase:tenant-1:cs-1" });
    const [route] = purchaseSagaRoutes({
      tenantId: "tenant-1",
      temporalAddress: "temporal.local:7233",
      trigger: { activities: app.activities, capturePayment: app.payments.activities.capturePayment },
    });
    if (route === undefined) throw new Error("route not found");

    const response = await route.handle({
      body: { checkoutSessionId: "cs-1", cartRef: "cart-1", customerRef: "customer-1", pspToken: "tok_test" },
      params: {},
      query: {},
      context,
    });

    expect(startPurchase).toHaveBeenCalledWith("temporal.local:7233", {
      tenantId: "tenant-1",
      checkoutSessionId: "cs-1",
      cartRef: "cart-1",
      customerRef: "customer-1",
    });
    expect(response).toEqual({ status: 202, body: { status: "started", workflowId: "purchase:tenant-1:cs-1" } });
  });

  it("without a configured Temporal server, runs the saga in-process synchronously and completes it", async () => {
    const app = wireAll();
    const { checkoutSessionId } = await seedReadyCheckout(app);
    const [route] = purchaseSagaRoutes({
      tenantId: "tenant-1",
      temporalAddress: undefined,
      trigger: { activities: app.activities, capturePayment: app.payments.activities.capturePayment },
    });
    if (route === undefined) throw new Error("route not found");

    const response = await route.handle({
      body: { checkoutSessionId, cartRef: "cart-1", customerRef: "customer-1", pspToken: "tok_test_visa" },
      params: {},
      query: {},
      context,
    });

    expect(response.status).toBe(200);
    expect((response.body as { status: string; orderRef: string }).status).toBe("completed");
    expect((response.body as { status: string; orderRef: string }).orderRef.length).toBeGreaterThan(0);
    expect(startPurchase).not.toHaveBeenCalled();
  });

  it("without a configured Temporal server, surfaces a saga failure as BusinessRuleError", async () => {
    const app = wireAll();
    const { checkoutSessionId, productId } = await seedReadyCheckout(app);
    // Exhaust the 10 units `seedReadyCheckout` received, under a DIFFERENT reference, so the
    // saga's own `reserveStock` activity finds no warehouse with enough available stock and the
    // deterministic core reaches its graceful `inventory_unavailable` failed outcome (the session
    // itself still exists, so `failCheckout` succeeds too — unlike an unknown checkoutSessionId,
    // which would fail `failCheckout` itself and throw a raw NotFoundError instead).
    const exhausted = await app.inventory.activities.reserveStock.execute({
      productId,
      warehouseId: "wh-1",
      quantity: 10,
      reference: "test-exhaust-stock",
    });
    expect(exhausted.ok).toBe(true);

    const [route] = purchaseSagaRoutes({
      tenantId: "tenant-1",
      temporalAddress: undefined,
      trigger: { activities: app.activities, capturePayment: app.payments.activities.capturePayment },
    });
    if (route === undefined) throw new Error("route not found");

    await expect(
      route.handle({
        body: { checkoutSessionId, cartRef: "cart-1", customerRef: "customer-1", pspToken: "tok_test" },
        params: {},
        query: {},
        context,
      }),
    ).rejects.toBeInstanceOf(BusinessRuleError);
  });
});
