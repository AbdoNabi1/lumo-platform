/**
 * Outbound ports (hexagonal) — Reporting **consumes events only** and references the semantic analytics engine
 * through this port. It never queries a business context directly and owns no business entities. The query port
 * runs a report definition against the analytics read-store (built from events); in-memory stub in
 * `infrastructure/`; production swaps the real `@platform/analytics` semantic-engine adapter.
 */

export interface RunReportInput {
  readonly reportType: string;
  readonly metricRefs: readonly string[];
  readonly dimensionRefs: readonly string[];
  readonly filters: Readonly<Record<string, string>>;
}

/** The semantic analytics engine — runs a report definition and returns the aggregated result summary. */
export interface AnalyticsQueryPort {
  run(input: RunReportInput): Promise<{ readonly rowCount: number; readonly summary: Readonly<Record<string, number>> }>;
}
