import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { PaymentIntentRepository } from "../domain/payment-intent-repository";
import {
  canTransitionPayment,
  type PaymentStatusValue,
} from "../domain/value-objects/payment-status";
import type { ProcessedWebhookStore } from "./ports";

export interface RecordWebhookInput {
  readonly paymentIntentId: string;
  readonly provider: string;
  readonly webhookEventId: string;
  /** The webhook kind — mapped to a lifecycle transition when it names one (authorized/failed/cancelled/expired). */
  readonly kind: string;
}

export interface RecordWebhookOutput {
  readonly processed: boolean;
  readonly status: string | null;
}

export interface RecordWebhookDeps {
  readonly intents: PaymentIntentRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  readonly processedWebhooks: ProcessedWebhookStore;
}

const WEBHOOK_TRANSITIONS: ReadonlySet<PaymentStatusValue> = new Set([
  "authorized",
  "failed",
  "cancelled",
  "expired",
]);

/**
 * Records a PSP webhook, **replay-safe**: the first `(provider, webhookEventId)` is processed; a duplicate/
 * replayed webhook is deduped (`processed: false`, no-op success — retry-safe). On first processing it
 * appends a webhook attempt, raises `payments.webhook.received`, and — when the webhook kind names a
 * lifecycle status — applies the validated transition. Signature verification is the PSP adapter's job.
 */
export class RecordWebhook implements UseCase<
  RecordWebhookInput,
  RecordWebhookOutput,
  DomainError
> {
  constructor(private readonly deps: RecordWebhookDeps) {}

  async execute(input: RecordWebhookInput): Promise<Result<RecordWebhookOutput, DomainError>> {
    const claimed = await this.deps.processedWebhooks.claim(input.provider, input.webhookEventId);
    if (!claimed) {
      return ok({ processed: false, status: null }); // duplicate/replayed webhook — idempotent no-op
    }

    return this.deps.unitOfWork.run<Result<RecordWebhookOutput, DomainError>>(async (tx) => {
      const intent = await this.deps.intents.findById(input.paymentIntentId, tx);
      if (intent === null) return err(new NotFoundError("Payment intent not found"));
      try {
        intent.recordWebhook(
          input.provider,
          input.webhookEventId,
          input.kind,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
        const kind = input.kind as PaymentStatusValue;
        if (WEBHOOK_TRANSITIONS.has(kind) && canTransitionPayment(intent.status.value, kind)) {
          intent.transition(
            kind,
            this.deps.idGenerator.generate(),
            this.deps.clock.now(),
            {},
            "webhook",
          );
        }
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.intents.save(intent, tx);
      return ok({ processed: true, status: intent.status.value });
    });
  }
}
