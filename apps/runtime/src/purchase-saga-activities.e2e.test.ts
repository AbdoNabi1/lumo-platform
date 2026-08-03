import { describe, expect, it } from "vitest";
import { runPurchaseSaga, type PurchaseSagaInput } from "@platform/temporal";
import { wireSynchronousCapture } from "./purchase-saga-activities";
import { seedReadyCheckout, wireAll } from "./purchase/purchase-saga-test-fixture";

describe("purchase saga activities (end to end, real application-layer calls)", () => {
  it("runs the full deterministic saga against real Catalog/Pricing/Inventory/Checkout/Payments/Orders/Notifications", async () => {
    const app = wireAll();
    const { checkoutSessionId } = await seedReadyCheckout(app);

    // --- run the REAL deterministic saga core against the REAL activities ---
    // `wireSynchronousCapture` binds each of `app.activities`'s prototype methods explicitly (a
    // plain object spread would silently drop them) and captures the payment intent ref created by
    // `createPaymentIntent` so `awaitCapture` can call the real `CapturePayment` use case with it.
    const { activities: wrapped, awaitCapture } = wireSynchronousCapture(
      app.activities,
      app.payments.activities.capturePayment,
      "tok_test_visa",
    );
    const input: PurchaseSagaInput = {
      tenantId: "tenant-1",
      checkoutSessionId,
      cartRef: "cart-1",
      customerRef: "customer-1",
    };

    const outcome = await runPurchaseSaga(wrapped, input, awaitCapture);

    expect(outcome.status).toBe("completed");
    if (outcome.status !== "completed") throw new Error("unreachable");
    expect(outcome.orderRef.length).toBeGreaterThan(0);

    // --- verify every real side effect actually happened, via each context's own outbox ---
    await app.orders.drainOutbox();
    // `orders.order.awaiting_payment` is a real published event too, but the in-memory test bus
    // (composition.ts's subscription list) doesn't subscribe to it — `deliveredEventTypes` only
    // reflects subscribed topics, not everything the outbox actually carried.
    expect(app.orders.deliveredEventTypes).toContain("orders.order.created");
    expect(app.orders.deliveredEventTypes).toContain("orders.order.payment_received");

    await app.checkout.drainOutbox();
    expect(app.checkout.deliveredEventTypes).toContain("checkout.checkout_session.completed");

    await app.payments.drainOutbox();
    expect(app.payments.deliveredEventTypes.length).toBeGreaterThan(0);

    const listed = await app.inventory.inventory.list({});
    const items = (listed.body as { items: { onHand: number; reserved: number }[] }).items;
    expect(items.some((i) => i.onHand === 8 && i.reserved === 0)).toBe(true); // 10 received - 2 committed, reservation cleared

    await app.notifications.drainOutbox();
    expect(app.notifications.deliveredEventTypes.length).toBeGreaterThan(0);
  });
});
