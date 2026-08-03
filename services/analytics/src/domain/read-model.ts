/**
 * A **read-model descriptor** — the read side Analytics is allowed to query (design §9: reads are
 * read-model-only; Analytics never touches a business context's tables). It declares the read model's
 * queryable `measures` (numeric fields a metric may aggregate) and `dimensions` (fields a query may
 * group/filter by). The {@link ReadModelRegistry} holds these so {@link SemanticValidation} can prove a
 * metric's measure and a query's dimensions actually exist before any read-store call.
 */
export interface ReadModelDescriptor {
  readonly name: string;
  readonly measures: readonly string[];
  readonly dimensions: readonly string[];
}

export function defineReadModel(
  name: string,
  measures: readonly string[],
  dimensions: readonly string[],
): ReadModelDescriptor {
  return { name, measures: [...measures], dimensions: [...dimensions] };
}
