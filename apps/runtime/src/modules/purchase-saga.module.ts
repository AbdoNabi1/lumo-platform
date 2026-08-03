import { NativeConnection } from "@temporalio/worker";
import { createPurchaseWorker } from "@platform/temporal";
import type { ModuleContext, RuntimeModule } from "../module";
import { buildPurchaseSagaActivities } from "../composition";

/**
 * The Purchase Saga (ADR-0012) as a runtime module. The activities are now fully composable (see
 * `apps/runtime/src/purchase-saga-activities.ts`, proven end-to-end in
 * `purchase-saga-activities.e2e.test.ts` against real Catalog/Pricing/Inventory/Checkout/Payments/
 * Orders/Notifications) — the gate `worker.ts` used to record ("registering a worker whose
 * activities cannot exist would be a fake adapter") is closed.
 *
 * What remains gated is connecting to an actual Temporal server: `TEMPORAL_ADDRESS` is optional
 * (`config.ts`) because no Temporal deployment has ever been reachable in this environment (same
 * standing constraint as every other live-infra dependency this project has recorded). When unset,
 * this module logs and does nothing — it does not fail boot, and it does not fake a connection.
 */
export function purchaseSagaModule(): RuntimeModule {
  return {
    name: "purchase-saga",
    version: "1.0.0",
    async start({ core }: ModuleContext) {
      if (core.config.TEMPORAL_ADDRESS === undefined) {
        core.logger.info("purchase-saga worker skipped: TEMPORAL_ADDRESS not configured");
        return;
      }
      const activities = buildPurchaseSagaActivities(core);
      const connection = await NativeConnection.connect({ address: core.config.TEMPORAL_ADDRESS });
      const worker = await createPurchaseWorker(connection, activities);
      // `worker.run()` polls the task queue until `shutdown()` — intentionally not awaited here.
      const run = worker.run().catch((error: unknown) => {
        core.logger.error("purchase-saga worker exited", { error: String(error) });
      });
      core.logger.info("purchase-saga worker started", { address: core.config.TEMPORAL_ADDRESS });
      return {
        stop: async () => {
          worker.shutdown();
          await run;
          await connection.close();
        },
      };
    },
  };
}
