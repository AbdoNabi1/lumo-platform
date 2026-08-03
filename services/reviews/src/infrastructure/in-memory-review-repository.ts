import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { Review } from "../domain/review";
import type { ReviewRepository } from "../domain/review-repository";

export interface InMemoryReviewRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `ReviewRepository`. Writes the aggregate's events to the outbox on save. */
export class InMemoryReviewRepository implements ReviewRepository {
  private readonly store = new Map<string, Review>();
  private readonly deps: InMemoryReviewRepositoryDeps;

  constructor(deps: InMemoryReviewRepositoryDeps) {
    this.deps = deps;
  }

  async save(review: Review, tx?: unknown): Promise<void> {
    this.store.set(review.id.toString(), review);
    await this.deps.outbox.write(review.pullDomainEvents(), this.deps.context, tx);
  }

  async findById(id: string): Promise<Review | null> {
    return this.store.get(id) ?? null;
  }
}
