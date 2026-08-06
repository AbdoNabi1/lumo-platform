import { describe, expect, it, vi } from "vitest";
import type { Clock } from "@platform/contracts";
import type { Logger } from "@platform/utils";
import { buildJobs } from "./scheduler";
import type { RuntimeCore } from "./composition";

const silentLogger: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  child: () => silentLogger,
};

function fakeCore(prisma: {
  count: ReturnType<typeof vi.fn>;
  deleteMany: ReturnType<typeof vi.fn>;
}): RuntimeCore {
  const clock: Clock = { now: () => new Date("2026-08-12T00:00:00.000Z") };
  return {
    config: { OUTBOX_RETENTION_DAYS: 7 } as RuntimeCore["config"],
    clock,
    logger: silentLogger,
    // Deliberately partial fixture (only the fields this suite exercises) — needs the `unknown`
    // hop since it has no structural overlap with the full `RuntimeCore["prisma"]` (Database) type.
    prisma: {
      outboxEntry: { count: prisma.count, deleteMany: prisma.deleteMany },
    } as unknown as RuntimeCore["prisma"],
  } as RuntimeCore;
}

describe("outbox-prune job (C2-3)", () => {
  it("prunes by age alone, NOT by status — production (CDC) rows never reach status=published", async () => {
    const count = vi.fn().mockResolvedValue(0);
    const deleteMany = vi.fn().mockResolvedValue({ count: 3 });
    const core = fakeCore({ count, deleteMany });

    await buildJobs(core)[0]!.run();

    // The predicate must be age-only: no `status` key anywhere in the delete filter.
    expect(deleteMany).toHaveBeenCalledTimes(1);
    const deleteArgs = deleteMany.mock.calls[0]![0];
    expect(deleteArgs.where).not.toHaveProperty("status");
    expect(deleteArgs.where.createdAt.lt).toBeInstanceOf(Date);
    expect(deleteArgs.where.createdAt.lt.toISOString()).toBe("2026-08-05T00:00:00.000Z");
  });

  it("warns (does not throw or skip pruning) when rows past retention were never marked published", async () => {
    const count = vi.fn().mockResolvedValue(5); // 5 stale "pending" rows — CDC never confirmed
    const deleteMany = vi.fn().mockResolvedValue({ count: 5 });
    const core = fakeCore({ count, deleteMany });
    const warn = vi.fn();
    // `Logger`'s methods don't structurally overlap with a bare mock-fn shape (comparability fails).
    (core.logger as unknown as { warn: typeof warn }).warn = warn;

    await buildJobs(core)[0]!.run();

    expect(warn).toHaveBeenCalledWith(
      "outbox pruning rows CDC never confirmed published",
      expect.objectContaining({ count: 5 }),
    );
    // Still prunes — the warning is a signal, not a skip.
    expect(deleteMany).toHaveBeenCalledTimes(1);
  });

  it("does not warn when nothing is stuck past retention", async () => {
    const count = vi.fn().mockResolvedValue(0);
    const deleteMany = vi.fn().mockResolvedValue({ count: 0 });
    const core = fakeCore({ count, deleteMany });
    const warn = vi.fn();
    // `Logger`'s methods don't structurally overlap with a bare mock-fn shape (comparability fails).
    (core.logger as unknown as { warn: typeof warn }).warn = warn;

    await buildJobs(core)[0]!.run();

    expect(warn).not.toHaveBeenCalled();
  });
});
