import type { CheckAvailability, CommitReservation, ReleaseReservation, ReserveStock } from "@platform/inventory";
import type {
  CompleteCheckout,
  FailCheckout,
  GenerateOrderDraft,
  GeneratePaymentIntentRequest,
  ValidateCheckout,
} from "@platform/checkout";
import type { GetProduct } from "@platform/catalog";
import type { CapturePayment, CreatePaymentIntent, FailPayment, GetPaymentIntent, RefundPayment } from "@platform/payments";
import type { AdvanceOrder, CreateOrderFromCheckout } from "@platform/orders";
import type { CreateNotification } from "@platform/notifications";
import type { Result } from "@platform/types";
import type { DomainError } from "@platform/utils";
import type { CaptureWait, PurchaseSagaActivities, PurchaseSagaInput, QuoteResult } from "@platform/temporal";

export interface RuntimePurchaseSagaActivitiesDeps {
  readonly checkout: {
    readonly validateCheckout: ValidateCheckout;
    readonly generateOrderDraft: GenerateOrderDraft;
    readonly generatePaymentIntentRequest: GeneratePaymentIntentRequest;
    readonly completeCheckout: CompleteCheckout;
    readonly failCheckout: FailCheckout;
  };
  readonly catalog: { readonly getProduct: GetProduct };
  readonly inventory: {
    readonly checkAvailability: CheckAvailability;
    readonly reserveStock: ReserveStock;
    readonly releaseReservation: ReleaseReservation;
    readonly commitReservation: CommitReservation;
  };
  readonly payments: {
    readonly createPaymentIntent: CreatePaymentIntent;
    readonly capturePayment: CapturePayment;
    readonly failPayment: FailPayment;
    readonly refundPayment: RefundPayment;
    readonly getPaymentIntent: GetPaymentIntent;
  };
  readonly orders: {
    readonly createOrderFromCheckout: CreateOrderFromCheckout;
    readonly advanceOrder: AdvanceOrder;
  };
  readonly notifications: { readonly createNotification: CreateNotification };
}

/** One reserved line — packed into `reservationRef` since a purchase can span multiple products/warehouses. */
interface ReservationLine {
  readonly productId: string;
  readonly warehouseId: string;
  readonly reservationId: string;
}

function unwrap<T>(result: Result<T, DomainError>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

function parseReservations(reservationRef: string): readonly ReservationLine[] {
  return JSON.parse(reservationRef) as readonly ReservationLine[];
}

/**
 * Real implementation of `PurchaseSagaActivities` (ADR-0012) — every method calls a real
 * application-layer use case from an already-wired context; none is a fake/stub. Composed once
 * per process (the worker entrypoint) and handed to the Temporal workflow adapter
 * (`packages/temporal/src/runtime.ts`, `createPurchaseWorker`).
 *
 * Correlation note on `createPaymentIntent`/`placeOrder`: the saga captures payment BEFORE the
 * order exists (ADR-0012's fixed step order), so `PaymentIntent.orderRef` is seeded with
 * `checkoutSessionId` (a real, permanent, valid correlation key — not a placeholder) rather than
 * a not-yet-existing order id. `placeOrder` closes the loop directly: having just created the real
 * order AND knowing capture already succeeded (the saga only reaches `placeOrder` after
 * `awaitCapture` resolves), it calls `MarkOrderPaid` itself instead of depending on the
 * already-existing-but-differently-scoped `payments.payment_intent.captured` → `MarkOrderPaid`
 * Kafka path (`ordersConsumerModule`), which assumes the order already exists at capture time and
 * would never resolve for this saga's payment-before-order sequence.
 */
export class RuntimePurchaseSagaActivities implements PurchaseSagaActivities {
  constructor(private readonly deps: RuntimePurchaseSagaActivitiesDeps) {}

  async priceQuote(input: PurchaseSagaInput): Promise<QuoteResult> {
    const validation = unwrap(
      await this.deps.checkout.validateCheckout.execute({ checkoutSessionId: input.checkoutSessionId }),
    );
    if (!validation.valid) {
      throw new Error(`Checkout validation failed: ${validation.issues.join(", ")}`);
    }
    const draft = unwrap(
      await this.deps.checkout.generateOrderDraft.execute({ checkoutSessionId: input.checkoutSessionId }),
    );
    const lines: QuoteResult["lines"][number][] = [];
    for (const item of draft.items) {
      const product = unwrap(await this.deps.catalog.getProduct.execute({ productId: item.productRef }));
      lines.push({
        productRef: item.productRef,
        name: product.name,
        unitPriceAmountMinor: item.unitPriceMinor,
        quantity: item.quantity,
      });
    }
    return { currency: draft.currency, totalAmountMinor: draft.totals.grandTotalMinor, lines };
  }

  async reserveStock(
    input: PurchaseSagaInput,
    quote: QuoteResult,
  ): Promise<{ readonly reservationRef: string }> {
    const reservations: ReservationLine[] = [];
    for (const line of quote.lines) {
      const availability = unwrap(
        await this.deps.inventory.checkAvailability.execute({ productIds: [line.productRef] }),
      );
      const forProduct = availability.availability.find((a) => a.productId === line.productRef);
      const warehouse = forProduct?.byWarehouse.find((w) => w.available >= line.quantity);
      if (warehouse === undefined) {
        throw new Error(`No warehouse has sufficient stock for ${line.productRef}`);
      }
      const reserved = unwrap(
        await this.deps.inventory.reserveStock.execute({
          productId: line.productRef,
          warehouseId: warehouse.warehouseId,
          quantity: line.quantity,
          reference: input.checkoutSessionId,
        }),
      );
      reservations.push({
        productId: line.productRef,
        warehouseId: warehouse.warehouseId,
        reservationId: reserved.reservationId,
      });
    }
    return { reservationRef: JSON.stringify(reservations) };
  }

  async createPaymentIntent(
    input: PurchaseSagaInput,
    _quote: QuoteResult,
  ): Promise<{ readonly paymentIntentRef: string }> {
    const request = unwrap(
      await this.deps.checkout.generatePaymentIntentRequest.execute({ checkoutSessionId: input.checkoutSessionId }),
    );
    const created = unwrap(
      await this.deps.payments.createPaymentIntent.execute({
        orderRef: input.checkoutSessionId,
        amountMinor: request.amountMinor,
        currency: request.currency,
      }),
    );
    return { paymentIntentRef: created.paymentIntentId };
  }

  async placeOrder(
    input: PurchaseSagaInput,
    quote: QuoteResult,
    paymentIntentRef: string,
  ): Promise<{ readonly orderRef: string }> {
    const draft = unwrap(
      await this.deps.checkout.generateOrderDraft.execute({ checkoutSessionId: input.checkoutSessionId }),
    );
    const nameByProduct = new Map(quote.lines.map((l) => [l.productRef, l.name]));
    const created = unwrap(
      await this.deps.orders.createOrderFromCheckout.execute({
        checkoutRef: input.checkoutSessionId,
        customerRef: input.customerRef,
        currency: draft.currency,
        items: draft.items.map((item) => ({
          productRef: item.productRef,
          name: nameByProduct.get(item.productRef) ?? item.productRef,
          unitPriceMinor: item.unitPriceMinor,
          quantity: item.quantity,
        })),
        shippingAddress: draft.shippingAddress,
        billingAddress: draft.billingAddress,
        totals: draft.totals,
      }),
    );
    // Capture already succeeded (the saga only reaches `placeOrder` post-`awaitCapture`) — close
    // the loop directly rather than via the order-already-exists-assuming Kafka path (see class doc).
    // `createOrderFromCheckout` opens the checkout-driven lifecycle at `created`; the transition
    // table requires `created` → `awaiting_payment` → `payment_received` (no direct `created` →
    // paid edge), so both steps are driven explicitly via the same generic `AdvanceOrder`.
    unwrap(await this.deps.orders.advanceOrder.execute({ orderId: created.orderId, to: "awaiting_payment" }));
    unwrap(
      await this.deps.orders.advanceOrder.execute({
        orderId: created.orderId,
        to: "payment_received",
        paymentRef: paymentIntentRef,
      }),
    );
    return { orderRef: created.orderId };
  }

  async commitReservation(
    _input: PurchaseSagaInput,
    reservationRef: string,
    _orderRef: string,
  ): Promise<void> {
    for (const line of parseReservations(reservationRef)) {
      unwrap(
        await this.deps.inventory.commitReservation.execute({
          productId: line.productId,
          warehouseId: line.warehouseId,
          reservationId: line.reservationId,
        }),
      );
    }
  }

  async releaseReservation(_input: PurchaseSagaInput, reservationRef: string): Promise<void> {
    for (const line of parseReservations(reservationRef)) {
      unwrap(
        await this.deps.inventory.releaseReservation.execute({
          productId: line.productId,
          warehouseId: line.warehouseId,
          reservationId: line.reservationId,
        }),
      );
    }
  }

  async cancelPaymentIntent(_input: PurchaseSagaInput, paymentIntentRef: string): Promise<void> {
    // No dedicated "cancel" use case exists in Payments — `FailPayment` is the correct reuse for
    // an intent that never captured (see the Integration Sprint trace: `services/payments` has
    // `CreatePaymentIntent`/`CapturePayment`/`FailPayment`/`RefundPayment`, no `CancelIntent`).
    unwrap(
      await this.deps.payments.failPayment.execute({ paymentIntentId: paymentIntentRef, reason: "checkout_failed" }),
    );
  }

  async refundPayment(_input: PurchaseSagaInput, paymentIntentRef: string): Promise<void> {
    const intent = unwrap(await this.deps.payments.getPaymentIntent.execute({ paymentIntentId: paymentIntentRef }));
    unwrap(
      await this.deps.payments.refundPayment.execute({
        paymentIntentId: paymentIntentRef,
        amountMinor: intent.amountMinor,
        currency: intent.currency,
      }),
    );
  }

  async completeCheckout(input: PurchaseSagaInput, orderRef: string): Promise<void> {
    unwrap(
      await this.deps.checkout.completeCheckout.execute({ checkoutSessionId: input.checkoutSessionId, orderRef }),
    );
  }

  async failCheckout(input: PurchaseSagaInput, reason: string): Promise<void> {
    unwrap(await this.deps.checkout.failCheckout.execute({ checkoutSessionId: input.checkoutSessionId, reason }));
  }

  async sendConfirmation(input: PurchaseSagaInput, orderRef: string): Promise<void> {
    unwrap(
      await this.deps.notifications.createNotification.execute({
        idempotencyKey: `purchase-confirmed-${orderRef}`,
        sourceRef: orderRef,
        recipient: { recipientRef: input.customerRef },
        channels: ["email"],
        template: { templateKey: "order-confirmed", bodyTemplate: "Your order {{orderRef}} is confirmed." },
        variables: { orderRef },
      }),
    );
  }

  /**
   * Money moved but the saga could not converge (ADR-0012 §3) — a human must look. Idempotency key
   * is `checkoutSessionId + detail`: a retried activity for the SAME anomaly dedupes (no spam); a
   * genuinely different anomaly for the same checkout still alerts.
   */
  async alertOperator(input: PurchaseSagaInput, detail: string): Promise<void> {
    unwrap(
      await this.deps.notifications.createNotification.execute({
        idempotencyKey: `purchase-alert-${input.checkoutSessionId}-${detail}`,
        sourceRef: input.checkoutSessionId,
        recipient: { recipientRef: "ops-team" },
        channels: ["email"],
        template: { templateKey: "purchase-saga-alert", bodyTemplate: "{{detail}}" },
        variables: { detail },
      }),
    );
  }
}

export interface SynchronousCaptureWiring {
  /** The saga's activities port, with `createPaymentIntent` intercepted to capture its ref. */
  readonly activities: PurchaseSagaActivities;
  readonly awaitCapture: CaptureWait;
}

/**
 * Wires a `PurchaseSagaActivities`/`CaptureWait` pair that captures payment SYNCHRONOUSLY inside
 * `awaitCapture`, for use where no durable Temporal workflow is driving the saga (Temporal signals
 * capture truth via `paymentCapturedSignal`/`paymentFailedSignal`, fed by a PSP webhook — no live
 * PSP webhook receiver exists in this environment, see `buildPurchaseSagaTrigger`). `capturedRef` is
 * threaded through a closure, not a saga input, because `CaptureWait` takes no parameters (Temporal
 * resolves it via signal, not a return value) — the same technique
 * `purchase-saga-activities.e2e.test.ts` proved end-to-end.
 */
export function wireSynchronousCapture(
  activities: RuntimePurchaseSagaActivities,
  capturePayment: CapturePayment,
  pspToken: string,
): SynchronousCaptureWiring {
  let capturedPaymentIntentRef: string | undefined;
  const wrapped: PurchaseSagaActivities = {
    priceQuote: (i) => activities.priceQuote(i),
    reserveStock: (i, q) => activities.reserveStock(i, q),
    createPaymentIntent: async (i, q) => {
      const result = await activities.createPaymentIntent(i, q);
      capturedPaymentIntentRef = result.paymentIntentRef;
      return result;
    },
    placeOrder: (i, q, p) => activities.placeOrder(i, q, p),
    commitReservation: (i, r, o) => activities.commitReservation(i, r, o),
    releaseReservation: (i, r) => activities.releaseReservation(i, r),
    cancelPaymentIntent: (i, p) => activities.cancelPaymentIntent(i, p),
    refundPayment: (i, p) => activities.refundPayment(i, p),
    completeCheckout: (i, o) => activities.completeCheckout(i, o),
    failCheckout: (i, r) => activities.failCheckout(i, r),
    sendConfirmation: (i, o) => activities.sendConfirmation(i, o),
    alertOperator: (i, d) => activities.alertOperator(i, d),
  };
  const awaitCapture: CaptureWait = async () => {
    if (capturedPaymentIntentRef === undefined) return "failed";
    const captured = await capturePayment.execute({ paymentIntentId: capturedPaymentIntentRef, pspToken });
    return captured.ok ? "captured" : "failed";
  };
  return { activities: wrapped, awaitCapture };
}
