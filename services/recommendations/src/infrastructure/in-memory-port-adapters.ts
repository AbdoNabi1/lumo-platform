import type { ProcessedInteractionStore } from "../application/ports";

/** In-memory {@link ProcessedInteractionStore}: the first `eventId` claims; replays return false (replay-safe). */
export class InMemoryProcessedInteractionStore implements ProcessedInteractionStore {
  private readonly seen = new Set<string>();
  async claim(eventId: string): Promise<boolean> {
    if (this.seen.has(eventId)) return false;
    this.seen.add(eventId);
    return true;
  }
}
