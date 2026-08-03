import { SEARCH_PUBLISHED_EVENTS } from "@platform/search";
import type { ModuleContext, RuntimeModule } from "../module";

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){2}$/;

/**
 * Search bounded context as a runtime module (Sprint 5.2, ADR-0020). Boot verification only — indexing is
 * asynchronous through the index provider port (OpenSearch/pgvector, a deferred build milestone). Search owns
 * the index only (Catalog is the source of truth). Fails the boot on a missing Postgres URL or a non-conforming
 * event type.
 */
export function searchModule(): RuntimeModule {
  return {
    name: "search",
    version: "1.0.0",
    validate({ core }: ModuleContext) {
      if (core.config.DATABASE_URL.trim().length === 0) {
        throw new Error("search requires DATABASE_URL (the search index config is Postgres-backed)");
      }
      const invalid = SEARCH_PUBLISHED_EVENTS.filter((type) => !EVENT_TYPE.test(type));
      if (invalid.length > 0) throw new Error(`search publishes invalid event type(s): ${invalid.join(", ")}`);
    },
  };
}
