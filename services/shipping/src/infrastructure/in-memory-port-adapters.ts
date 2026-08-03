import type { IdGenerator } from "@platform/contracts";
import type {
  CarrierProviderPort,
  FulfillmentPort,
  NotificationPort,
  ProcessedCarrierWebhookStore,
  ShipmentPackageRef,
  ShipmentDestination,
} from "../application/ports";

/** In-memory {@link FulfillmentPort}: records the shipment outcomes reported back to Fulfillment (reference only). */
export class InMemoryFulfillmentPort implements FulfillmentPort {
  readonly outcomes: { readonly fulfillmentRef: string; readonly outcome: string }[] = [];
  async notifyShipmentOutcome(input: { readonly fulfillmentRef: string; readonly outcome: string }): Promise<void> {
    this.outcomes.push(input);
  }
}

/**
 * In-memory {@link CarrierProviderPort} stub — a stand-in carrier. Issues a deterministic label + tracking
 * number and honours void requests. No provider-specific logic; production swaps a real per-carrier adapter.
 * Idempotency-key aware: a repeated `createLabel`/`voidLabel` returns the first result (retry-safe).
 */
export class InMemoryCarrierProviderPort implements CarrierProviderPort {
  private readonly labels = new Map<string, { readonly labelId: string; readonly trackingNumber: string; readonly format?: string }>();
  private readonly voids = new Map<string, { readonly voided: boolean }>();
  private readonly idGenerator: IdGenerator;

  constructor(idGenerator: IdGenerator) {
    this.idGenerator = idGenerator;
  }

  async createLabel(input: {
    readonly carrier: string;
    readonly service: string;
    readonly packages: readonly ShipmentPackageRef[];
    readonly destination?: ShipmentDestination;
    readonly idempotencyKey: string;
  }): Promise<{ readonly labelId: string; readonly trackingNumber: string; readonly format?: string }> {
    const existing = this.labels.get(input.idempotencyKey);
    if (existing !== undefined) return existing;
    const issued = { labelId: `lbl_${this.idGenerator.generate()}`, trackingNumber: `TRK${this.idGenerator.generate()}`, format: "pdf" };
    this.labels.set(input.idempotencyKey, issued);
    return issued;
  }

  async voidLabel(input: { readonly carrier: string; readonly labelId: string; readonly idempotencyKey: string }): Promise<{ readonly voided: boolean }> {
    const existing = this.voids.get(input.idempotencyKey);
    if (existing !== undefined) return existing;
    const result = { voided: true };
    this.voids.set(input.idempotencyKey, result);
    return result;
  }
}

/** In-memory {@link NotificationPort}: records the shipping events a real notifier would deliver (reference only). */
export class InMemoryNotificationPort implements NotificationPort {
  readonly sent: { readonly fulfillmentRef: string; readonly event: string }[] = [];
  async notify(input: { readonly fulfillmentRef: string; readonly event: string }): Promise<void> {
    this.sent.push(input);
  }
}

/** In-memory {@link ProcessedCarrierWebhookStore}: first `(carrier, webhookEventId)` claims; replays return false. */
export class InMemoryProcessedCarrierWebhookStore implements ProcessedCarrierWebhookStore {
  private readonly seen = new Set<string>();
  async claim(carrier: string, webhookEventId: string): Promise<boolean> {
    const key = `${carrier}:${webhookEventId}`;
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    return true;
  }
}
