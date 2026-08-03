import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { ReturnRequest } from "../domain/return-request";
import type { ReturnRequestRepository } from "../domain/return-request-repository";

export interface InMemoryReturnRequestRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `ReturnRequestRepository`. Writes the aggregate's events to the outbox on save. */
export class InMemoryReturnRequestRepository implements ReturnRequestRepository {
  private readonly store = new Map<string, ReturnRequest>();
  private readonly deps: InMemoryReturnRequestRepositoryDeps;

  constructor(deps: InMemoryReturnRequestRepositoryDeps) {
    this.deps = deps;
  }

  async save(request: ReturnRequest, tx?: unknown): Promise<void> {
    this.store.set(request.id.toString(), request);
    await this.deps.outbox.write(request.pullDomainEvents(), this.deps.context, tx);
  }

  async findById(id: string): Promise<ReturnRequest | null> {
    return this.store.get(id) ?? null;
  }
}
