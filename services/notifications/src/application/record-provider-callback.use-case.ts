import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { isDomainError } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError } from "@platform/utils";
import type { NotificationRepository } from "../domain/notification-repository";
import type { ProcessedProviderCallbackStore } from "./ports";

export interface RecordProviderCallbackInput {
  readonly notificationId: string;
  readonly provider: string;
  readonly callbackId: string;
  /** The provider callback kind — `delivered` or `failed` (bounce/reject); other kinds are recorded only. */
  readonly kind: string;
  readonly detail?: string;
}
export interface RecordProviderCallbackOutput {
  readonly processed: boolean;
  readonly status: string | null;
}

export interface RecordProviderCallbackDeps {
  readonly notifications: NotificationRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  readonly processedCallbacks: ProcessedProviderCallbackStore;
}

/**
 * Records a provider delivery callback, **replay-safe**: the first `(provider, callbackId)` is processed; a
 * duplicate/replayed callback is deduped (`processed: false`, no-op success). On first processing it appends a
 * history entry and — for `delivered` (from `sent`) — applies the validated transition. `failed` callbacks are
 * recorded; the retry policy is driven separately by the scheduler. Signature verification is the adapter's job.
 */
export class RecordProviderCallback implements UseCase<
  RecordProviderCallbackInput,
  RecordProviderCallbackOutput,
  DomainError
> {
  constructor(private readonly deps: RecordProviderCallbackDeps) {}

  async execute(
    input: RecordProviderCallbackInput,
  ): Promise<Result<RecordProviderCallbackOutput, DomainError>> {
    const claimed = await this.deps.processedCallbacks.claim(input.provider, input.callbackId);
    if (!claimed) return ok({ processed: false, status: null }); // duplicate/replayed callback — idempotent no-op

    return this.deps.unitOfWork.run<Result<RecordProviderCallbackOutput, DomainError>>(
      async (tx) => {
        const notification = await this.deps.notifications.findById(input.notificationId, tx);
        if (notification === null) return err(new NotFoundError("Notification not found"));
        try {
          notification.recordProviderCallback(
            input.kind,
            this.deps.idGenerator.generate(),
            this.deps.clock.now(),
          );
          if (input.kind === "delivered" && notification.status.value === "sent") {
            notification.markDelivered(
              this.deps.idGenerator.generate(),
              this.deps.clock.now(),
              "provider_callback",
            );
          }
        } catch (error) {
          if (isDomainError(error)) return err(error);
          throw error;
        }
        await this.deps.notifications.save(notification, tx);
        return ok({ processed: true, status: notification.status.value });
      },
    );
  }
}
