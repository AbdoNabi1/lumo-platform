import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { ShipmentRepository } from "../domain/shipment-repository";
import { canTransitionShipment, type ShipmentStatusValue } from "../domain/value-objects/shipment-status";
import type { ProcessedCarrierWebhookStore } from "./ports";

export interface RecordCarrierWebhookInput {
  readonly shipmentId: string;
  readonly carrier: string;
  readonly webhookEventId: string;
  /** The carrier webhook kind — always appended to tracking history; mapped to a validated transition when it names a status. */
  readonly kind: string;
  readonly description?: string;
  readonly location?: string;
}
export interface RecordCarrierWebhookOutput {
  readonly processed: boolean;
  readonly status: string | null;
}

export interface RecordCarrierWebhookDeps {
  readonly shipments: ShipmentRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  readonly processedWebhooks: ProcessedCarrierWebhookStore;
}

/** The carrier webhook kinds that name a lifecycle status Shipping applies (beyond the tracking-history append). */
const WEBHOOK_STATUSES: ReadonlySet<ShipmentStatusValue> = new Set([
  "in_transit",
  "out_for_delivery",
  "delivered",
  "delivery_failed",
  "returned",
  "exception",
]);

/**
 * Records a carrier webhook, **replay-safe**: the first `(carrier, webhookEventId)` is processed; a duplicate/
 * replayed webhook is deduped (`processed: false`, no-op success). On first processing it appends a tracking
 * event (`shipping.tracking.updated`) and — when the kind names a lifecycle status — applies the validated
 * transition. Signature verification is the carrier adapter's job.
 */
export class RecordCarrierWebhook implements UseCase<RecordCarrierWebhookInput, RecordCarrierWebhookOutput, DomainError> {
  constructor(private readonly deps: RecordCarrierWebhookDeps) {}

  async execute(input: RecordCarrierWebhookInput): Promise<Result<RecordCarrierWebhookOutput, DomainError>> {
    const claimed = await this.deps.processedWebhooks.claim(input.carrier, input.webhookEventId);
    if (!claimed) return ok({ processed: false, status: null }); // duplicate/replayed webhook — idempotent no-op

    return this.deps.unitOfWork.run<Result<RecordCarrierWebhookOutput, DomainError>>(async (tx) => {
      const shipment = await this.deps.shipments.findById(input.shipmentId, tx);
      if (shipment === null) return err(new NotFoundError("Shipment not found"));
      try {
        shipment.addTrackingEvent(input.kind, this.deps.idGenerator.generate(), this.deps.clock.now(), {
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.location !== undefined ? { location: input.location } : {}),
        });
        const kind = input.kind as ShipmentStatusValue;
        if (WEBHOOK_STATUSES.has(kind) && canTransitionShipment(shipment.status.value, kind)) {
          shipment.transition(kind, this.deps.idGenerator.generate(), this.deps.clock.now(), "carrier_webhook");
        }
      } catch (error) {
        if (isDomainError(error)) return err(error);
        throw error;
      }
      await this.deps.shipments.save(shipment, tx);
      return ok({ processed: true, status: shipment.status.value });
    });
  }
}
