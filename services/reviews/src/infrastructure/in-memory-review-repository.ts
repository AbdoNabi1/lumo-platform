import type { EventContext, OutboxWriter } from "@platform/messaging";
import type { Review } from "../domain/review";
import type { ReviewRepository } from "../domain/review-repository";

export interface InMemoryReviewRepositoryDeps {
  readonly outbox: OutboxWriter;
  readonly context: EventContext;
}

/** In-memory `ReviewRepository`. Persists the aggregate and writes events to the outbox on save. */
export class InMemoryReviewRepository implements ReviewRepository {
  private readonly store = new Map<string, Review>();
  private readonly outbox: OutboxWriter;
  private readonly context: EventContext;

  constructor(deps: InMemoryReviewRepositoryDeps) {
    this.outbox = deps.outbox;
    this.context = deps.context;
  }

  async save(review: Review, tx?: unknown): Promise<void> {
    this.store.set(review.id.toString(), review);
    await this.outbox.write(review.pullDomainEvents(), this.context, tx);
  }

  async findById(id: string): Promise<Review | null> {
    return this.store.get(id) ?? null;
  }

  async findByCustomerAndProduct(customerRef: string, productRef: string): Promise<Review | null> {
    for (const review of this.store.values()) {
      if (review.customerRef === customerRef && review.productRef === productRef) return review;
    }
    return null;
  }
}
