import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { FulfillmentOrderRepository } from "../domain/fulfillment-order-repository";
import {
  canTransitionFulfillment,
  type FulfillmentStatusValue,
} from "../domain/value-objects/fulfillment-status";
import type { ProcessedCarrierWebhookStore } from "./ports";

export interface RecordCarrierWebhookInput {
  readonly fulfillmentId: string;
  readonly carrier: string;
  readonly webhookEventId: string;
  /** The carrier webhook kind — mapped to a validated transition when it names a status. */
  readonly kind: string;
}
export interface RecordCarrierWebhookOutput {
  readonly processed: boolean;
  readonly status: string | null;
}

export interface RecordCarrierWebhookDeps {
  readonly fulfillments: FulfillmentOrderRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  readonly processedWebhooks: ProcessedCarrierWebhookStore;
}

/** The carrier webhook kinds that name a lifecycle status Fulfillment applies. */
const WEBHOOK_STATUSES: ReadonlySet<FulfillmentStatusValue> = new Set([
  "in_transit",
  "out_for_delivery",
  "delivered",
  "delivery_failed",
  "returned",
]);

/**
 * Records a carrier webhook, **replay-safe**: the first `(carrier, webhookEventId)` is processed; a duplicate/
 * replayed webhook is deduped (`processed: false`, no-op success). On first processing it appends a webhook
 * attempt and — when the kind names a lifecycle status — applies the validated transition. Signature
 * verification is the carrier adapter's job.
 */
export class RecordCarrierWebhook implements UseCase<
  RecordCarrierWebhookInput,
  RecordCarrierWebhookOutput,
  DomainError
> {
  constructor(private readonly deps: RecordCarrierWebhookDeps) {}

  async execute(
    input: RecordCarrierWebhookInput,
  ): Promise<Result<RecordCarrierWebhookOutput, DomainError>> {
    const claimed = await this.deps.processedWebhooks.claim(input.carrier, input.webhookEventId);
    if (!claimed) return ok({ processed: false, status: null }); // duplicate/replayed webhook — idempotent no-op

    return this.deps.unitOfWork.run<Result<RecordCarrierWebhookOutput, DomainError>>(async (tx) => {
      const order = await this.deps.fulfillments.findById(input.fulfillmentId, tx);
      if (order === null) return err(new NotFoundError("Fulfillment not found"));
      try {
        order.recordCarrierWebhook(
          input.kind,
          this.deps.idGenerator.generate(),
          this.deps.clock.now(),
        );
        const kind = input.kind as FulfillmentStatusValue;
        if (WEBHOOK_STATUSES.has(kind) && canTransitionFulfillment(order.status.value, kind)) {
          order.transition(
            kind,
            this.deps.idGenerator.generate(),
            this.deps.clock.now(),
            "carrier_webhook",
          );
        }
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.fulfillments.save(order, tx);
      return ok({ processed: true, status: order.status.value });
    });
  }
}
