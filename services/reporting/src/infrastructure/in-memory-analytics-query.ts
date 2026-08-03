import type { AnalyticsQueryPort, RunReportInput } from "../application/ports";

/**
 * In-memory {@link AnalyticsQueryPort} stub — stands in for the `@platform/analytics` semantic engine. Returns a
 * deterministic summary (one aggregate per selected metric) so report generation is testable without the
 * ClickHouse read-store. Production swaps the real semantic-engine adapter; the domain depends on neither.
 */
export class InMemoryAnalyticsQuery implements AnalyticsQueryPort {
  async run(input: RunReportInput): Promise<{ readonly rowCount: number; readonly summary: Readonly<Record<string, number>> }> {
    const summary: Record<string, number> = {};
    input.metricRefs.forEach((ref, i) => {
      summary[ref] = (i + 1) * 100;
    });
    return { rowCount: input.dimensionRefs.length > 0 ? input.dimensionRefs.length * 10 : 1, summary };
  }
}
