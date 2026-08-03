import { SemanticRegistry, registerFinanceSemantics, FinanceMetricIds } from "@platform/analytics";
import type { HealthCheck } from "@platform/health";
import type { ModuleContext, RuntimeModule } from "../module";

/**
 * Analytics bounded context as a runtime module (D-064). On verification it builds the governed
 * semantic layer (metric/dimension catalog) and registers the canonical Finance metrics — failing the
 * boot if registration fails or a canonical metric is missing. This guarantees the runtime never comes
 * up with a broken or absent semantic layer. It contributes a health check reporting the catalog is
 * populated. Read-model-only; imports no business context (D-064 boundary).
 */
export function analyticsModule(): RuntimeModule {
  const registry = new SemanticRegistry();
  return {
    name: "analytics",
    version: "1.0.0",
    validate(_ctx: ModuleContext) {
      const registered = registerFinanceSemantics(registry);
      if (!registered.ok) {
        throw new Error(`analytics semantic layer failed to register: ${registered.error.message}`);
      }
      if (registry.metrics.get(FinanceMetricIds.grossMargin) === null) {
        throw new Error("analytics semantic layer is missing canonical metric finance.gross_margin");
      }
    },
    health(_ctx: ModuleContext): readonly HealthCheck[] {
      return [
        {
          name: "analytics-semantic-layer",
          probe: async () => {
            if (registry.metrics.list().length === 0) {
              throw new Error("semantic layer catalog is empty");
            }
          },
        },
      ];
    },
  };
}
