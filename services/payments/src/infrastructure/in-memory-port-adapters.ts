import type {
  FinancePort,
  NotificationPort,
  OrdersPort,
  PaymentProvider,
  ProcessedWebhookStore,
} from "../application/ports";

/**
 * Deterministic in-memory stubs for the Payments outbound ports — stand-ins for the real PSP/Orders/Finance/
 * Notifications adapters (or the ADR-0012 saga activities) that own the work. They let the Payments slice run
 * + be tested offline; production swaps them at the composition root. They contain no business logic Payments
 * owns; the PSP stub is deliberately provider-agnostic (no provider-specific behaviour).
 */

export class InMemoryPaymentProvider implements PaymentProvider {
  async createIntent(request: {
    readonly orderRef: string;
  }): Promise<{ providerIntentId: string; clientHandle?: string }> {
    return { providerIntentId: `pi_${request.orderRef}` };
  }
  async capture(): Promise<void> {}
  async cancel(): Promise<void> {}
  async refund(): Promise<void> {}
  async verifyWebhook(): Promise<boolean> {
    return true;
  }
}

export class InMemoryOrdersPort implements OrdersPort {
  readonly notified: { orderRef: string; outcome: string }[] = [];
  async notifyPaymentOutcome(input: { orderRef: string; outcome: string }): Promise<void> {
    this.notified.push({ orderRef: input.orderRef, outcome: input.outcome });
  }
}

export class InMemoryFinancePort implements FinancePort {
  readonly recorded: { orderRef: string; kind: string }[] = [];
  async recordPayment(input: { orderRef: string; kind: string }): Promise<void> {
    this.recorded.push({ orderRef: input.orderRef, kind: input.kind });
  }
}

export class InMemoryNotificationPort implements NotificationPort {
  async notify(): Promise<void> {}
}

/** In-memory webhook idempotency: the first claim of a `(provider, eventId)` wins; replays return false. */
export class InMemoryProcessedWebhookStore implements ProcessedWebhookStore {
  private readonly seen = new Set<string>();
  async claim(provider: string, webhookEventId: string): Promise<boolean> {
    const key = `${provider}:${webhookEventId}`;
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    return true;
  }
}
