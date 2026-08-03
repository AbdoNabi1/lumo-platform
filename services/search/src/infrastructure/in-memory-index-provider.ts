import type { IndexDocumentInput, IndexProviderPort } from "../application/ports";

/**
 * In-memory {@link IndexProviderPort} stub — stands in for the OpenSearch/pgvector backend (ADR-0020). Upsert
 * and delete are idempotent by `(indexKey, productRef)`. Production swaps the real hybrid backend; the domain
 * never depends on either.
 */
export class InMemoryIndexProvider implements IndexProviderPort {
  private readonly docs = new Map<string, IndexDocumentInput>();

  private key(indexKey: string, productRef: string): string {
    return `${indexKey}::${productRef}`;
  }

  async upsert(input: IndexDocumentInput): Promise<{ readonly created: boolean }> {
    const key = this.key(input.indexKey, input.productRef);
    const created = !this.docs.has(key);
    this.docs.set(key, input);
    return { created };
  }

  async remove(input: { readonly indexKey: string; readonly productRef: string }): Promise<{ readonly existed: boolean }> {
    return { existed: this.docs.delete(this.key(input.indexKey, input.productRef)) };
  }
}
