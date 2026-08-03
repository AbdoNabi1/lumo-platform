import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const createBody = z.object({ indexKey: z.string().min(1), facetFields: z.array(z.string().min(1)).optional(), sortableFields: z.array(z.string().min(1)).optional() });
const documentBody = z.object({ indexKey: z.string().min(1), productRef: z.string().min(1), title: z.string().min(1), tokens: z.array(z.string()).optional(), facets: z.record(z.string(), z.string()).optional() });
const removeBody = z.object({ indexKey: z.string().min(1), productRef: z.string().min(1) });
const synonymBody = z.object({ indexKey: z.string().min(1), term: z.string().min(1), synonyms: z.array(z.string().min(1)).min(1) });
const suggestionBody = z.object({ indexKey: z.string().min(1), term: z.string().min(1), weight: z.number().nonnegative() });
const queryBody = z.object({ indexKey: z.string().min(1), query: z.string().min(1), resultCount: z.number().int().nonnegative() });
const advanceBody = z.object({ indexKey: z.string().min(1), to: z.string().min(1) });

/**
 * The v1 admin HTTP surface for Search (Sprint 5.2, ADR-0020): create an index, index/remove product snapshots
 * (async via the provider port), manage synonyms/suggestions, log queries, and advance the index lifecycle.
 * Search owns the index only — Catalog is the source of truth for products.
 */
export function searchRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({ method: "POST", path: "/search-indexes", version: 1, permission: "search:create_index", idempotent: true, summary: "Create a search index", schema: { body: createBody }, handle: ({ body, context }) => admin.search.create(context.principal, body) }),
    defineRoute({ method: "POST", path: "/search-indexes/documents", version: 1, permission: "search:index", idempotent: true, summary: "Index a product snapshot (async via the index provider)", schema: { body: documentBody }, handle: ({ body, context }) => admin.search.indexDocument(context.principal, body) }),
    defineRoute({ method: "POST", path: "/search-indexes/documents/remove", version: 1, permission: "search:index", idempotent: true, summary: "Remove a product snapshot from the index", schema: { body: removeBody }, handle: ({ body, context }) => admin.search.removeDocument(context.principal, body) }),
    defineRoute({ method: "POST", path: "/search-indexes/synonyms", version: 1, permission: "search:config", summary: "Add/update a merchant synonym group", schema: { body: synonymBody }, handle: ({ body, context }) => admin.search.synonym(context.principal, body) }),
    defineRoute({ method: "POST", path: "/search-indexes/suggestions", version: 1, permission: "search:config", summary: "Add/update an autocomplete suggestion", schema: { body: suggestionBody }, handle: ({ body, context }) => admin.search.suggestion(context.principal, body) }),
    defineRoute({ method: "POST", path: "/search-indexes/queries", version: 1, permission: "search:query", summary: "Log a search query (search analytics)", schema: { body: queryBody }, handle: ({ body, context }) => admin.search.query(context.principal, body) }),
    defineRoute({ method: "POST", path: "/search-indexes/transitions", version: 1, permission: "search:transition", summary: "Advance the index lifecycle (rebuild/activate/disable)", schema: { body: advanceBody }, handle: ({ body, context }) => admin.search.advance(context.principal, body) }),
  ] as readonly RouteDefinition[];
}
