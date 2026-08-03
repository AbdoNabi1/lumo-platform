/**
 * Outbound ports (hexagonal) — Recommendations is **event-driven**: it consumes interaction integration events
 * (a purchase, a view) and regenerates sets. `ProcessedInteractionStore` makes that consumption **replay-safe**
 * — a redelivered interaction event is deduped. In-memory stub in `infrastructure/`; production swaps the real
 * inbox-backed store. Recommendations owns no products (Catalog is the source of truth) — there is no port to it.
 */

/** Replay-safe interaction-event idempotency: `claim` returns false when this `eventId` was already processed. */
export interface ProcessedInteractionStore {
  claim(eventId: string): Promise<boolean>;
}
