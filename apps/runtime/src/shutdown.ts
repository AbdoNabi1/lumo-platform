import { logger } from "@platform/utils";

/** One named cleanup step. `run` may be sync or async; a throw is isolated, never fatal. */
export interface ShutdownStep {
  readonly name: string;
  run(): Promise<void> | void;
}

/**
 * Production graceful shutdown (F4). The returned handler is safe to wire directly to
 * SIGINT/SIGTERM:
 *  - **reentrant-safe** — a second signal is ignored while shutting down;
 *  - **bounded** — if cleanup hangs past `timeoutMs`, the process is force-exited (code 1);
 *  - **best-effort ordered** — steps run in order; one failing step is logged and does NOT skip
 *    the remaining steps (all resources still get a close attempt);
 *  - **deterministic exit code** — 0 when every step succeeded, 1 if any step failed or timed out;
 *  - **never rejects / no hanging promise** — the internal async runner always reaches
 *    `process.exit`, so the `void` invocation cannot leave an unhandled rejection.
 * Ordering and the resources cleaned are the caller's responsibility (passed as `steps`).
 */
export function createShutdown(
  processName: string,
  steps: readonly ShutdownStep[],
  timeoutMs: number,
): (signal: string) => void {
  let started = false;
  return (signal: string): void => {
    if (started) return;
    started = true;
    logger.info(`${processName} shutting down`, { signal });
    const deadline = setTimeout(() => {
      logger.error(`${processName} shutdown timed out; forcing exit`);
      process.exit(1);
    }, timeoutMs);
    deadline.unref();
    void (async () => {
      let code = 0;
      for (const step of steps) {
        try {
          await step.run();
        } catch (error) {
          code = 1;
          logger.error(`${processName} shutdown step failed`, {
            step: step.name,
            error: String(error),
          });
        }
      }
      clearTimeout(deadline);
      process.exit(code);
    })();
  };
}
