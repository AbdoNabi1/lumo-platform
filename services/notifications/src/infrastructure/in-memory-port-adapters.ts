import type {
  DeliveryRequest,
  DeliveryResult,
  EmailProviderPort,
  ProcessedProviderCallbackStore,
  PushProviderPort,
  SmsProviderPort,
  WebhookProviderPort,
} from "../application/ports";

/**
 * A single in-memory provider stub. Idempotency-key aware — a repeated `send` with the same key returns the
 * first result (retry-safe), mirroring a real provider. Records every accepted request for inspection/tests.
 * No provider-specific logic; production swaps a real adapter per channel.
 */
class InMemoryProvider {
  readonly sent: DeliveryRequest[] = [];
  private readonly seen = new Map<string, DeliveryResult>();
  private counter = 0;

  async send(request: DeliveryRequest): Promise<DeliveryResult> {
    const existing = this.seen.get(request.idempotencyKey);
    if (existing !== undefined) return existing;
    this.sent.push(request);
    const result: DeliveryResult = {
      accepted: true,
      providerMessageId: `pmsg_${(this.counter += 1)}`,
    };
    this.seen.set(request.idempotencyKey, result);
    return result;
  }
}

export class InMemoryEmailProviderPort extends InMemoryProvider implements EmailProviderPort {}
export class InMemorySmsProviderPort extends InMemoryProvider implements SmsProviderPort {}
export class InMemoryPushProviderPort extends InMemoryProvider implements PushProviderPort {}
export class InMemoryWebhookProviderPort extends InMemoryProvider implements WebhookProviderPort {}

/** In-memory {@link ProcessedProviderCallbackStore}: first `(provider, callbackId)` claims; replays return false. */
export class InMemoryProcessedProviderCallbackStore implements ProcessedProviderCallbackStore {
  private readonly seen = new Set<string>();
  async claim(provider: string, callbackId: string): Promise<boolean> {
    const key = `${provider}:${callbackId}`;
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    return true;
  }
}
