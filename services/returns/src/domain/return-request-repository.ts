import type { ReturnRequest } from "./return-request";

/** Persistence port for {@link ReturnRequest}. The optional `tx` scopes the call to the caller's transaction (ADR-0003). */
export interface ReturnRequestRepository {
  save(request: ReturnRequest, tx?: unknown): Promise<void>;
  findById(id: string, tx?: unknown): Promise<ReturnRequest | null>;
}
