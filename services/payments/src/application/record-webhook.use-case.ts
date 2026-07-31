import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { Guard, isDomainError } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { PaymentIntentRepository } from "../domain/payment-intent-repository";
import type { PaymentStatusValue } from "../domain/value-objects/payment-status";
import type { ProcessedWebhookStore } from "./ports";

export interface RecordWebhookInput {
  readonly paymentIntentId: string;
  readonly provider: string;
  readonly eventId: string;
  readonly kind: string;
}

export interface RecordWebhookOutput {
  readonly paymentIntentId: string;
  readonly status: string;
  readonly duplicate: boolean;
}

export interface RecordWebhookDeps {
  readonly intents: PaymentIntentRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  readonly processedWebhooks: ProcessedWebhookStore;
}

/** Webhook kinds that map directly onto a validated lifecycle transition (Sprint 4.8). Unrecognized kinds are still recorded, just don't transition. */
const KIND_TO_STATUS: Readonly<Record<string, PaymentStatusValue>> = {
  authorized: "authorized",
  captured: "captured",
  failed: "failed",
  cancelled: "cancelled",
  expired: "expired",
};

/** Records a PSP webhook idempotently (`ProcessedWebhookStore`, replay-safe) and maps its kind to a validated transition. */
export class RecordWebhook implements UseCase<
  RecordWebhookInput,
  RecordWebhookOutput,
  DomainError
> {
  private readonly deps: RecordWebhookDeps;

  constructor(deps: RecordWebhookDeps) {
    this.deps = deps;
  }

  async execute(input: RecordWebhookInput): Promise<Result<RecordWebhookOutput, DomainError>> {
    const provider = Guard.againstEmpty(input.provider, "provider");
    if (!provider.ok) return err(provider.error);
    const eventId = Guard.againstEmpty(input.eventId, "eventId");
    if (!eventId.ok) return err(eventId.error);

    return this.deps.unitOfWork.run<Result<RecordWebhookOutput, DomainError>>(async (tx) => {
      const intent = await this.deps.intents.findById(input.paymentIntentId, tx);
      if (intent === null) {
        return err(new NotFoundError("Payment intent not found"));
      }

      const alreadyProcessed = await this.deps.processedWebhooks.hasProcessed(
        input.provider,
        input.eventId,
      );
      if (alreadyProcessed) {
        return ok({
          paymentIntentId: intent.id.toString(),
          status: intent.status.value,
          duplicate: true,
        });
      }

      try {
        intent.recordWebhook(
          input.provider,
          input.kind,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
        const toStatus = KIND_TO_STATUS[input.kind];
        if (toStatus !== undefined) {
          intent.transition(toStatus, this.deps.idGenerator.generate(), this.deps.clock.now());
        }
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }

      await this.deps.intents.save(intent, tx);
      await this.deps.processedWebhooks.markProcessed(input.provider, input.eventId);
      return ok({
        paymentIntentId: intent.id.toString(),
        status: intent.status.value,
        duplicate: false,
      });
    });
  }
}
