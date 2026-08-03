import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import { PrismaEventRecordStore, foldRecord } from "./prisma-event-record-store";
import {
  NodeHashPort,
  RuntimeTransportEnvelopeFactory,
  SecretCredentialResolver,
} from "./tracking-adapters";
import { trackingModule } from "../modules/tracking.module";
import type { ModuleContext } from "../module";

const AT = new Date("2026-07-19T12:00:00.000Z");

function ctx(databaseUrl: string): ModuleContext {
  return { core: { config: { DATABASE_URL: databaseUrl } } } as unknown as ModuleContext;
}

describe("tracking module boot verification", () => {
  it("fails the boot without a database url — the record store is the replay source of truth", () => {
    expect(() => trackingModule().validate?.(ctx(""))).toThrow(/DATABASE_URL/);
  });

  it("passes with a configured database", () => {
    expect(() => trackingModule().validate?.(ctx("postgres://localhost/lumo"))).not.toThrow();
  });
});

describe("NodeHashPort", () => {
  it("produces a real lowercase-hex SHA-256 of the UTF-8 input", async () => {
    const digest = await new NodeHashPort().sha256Hex("lumo");
    expect(digest).toBe(createHash("sha256").update("lumo", "utf8").digest("hex"));
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
  });
});

// Version resolution moved onto `TrackingRegistrySnapshot` in M6.6.2 and is covered there, against
// the real loaded registry rather than a hand-written stand-in for one.

describe("SecretCredentialResolver", () => {
  const secrets = {
    get: (key: string) => (key === "META_TOKEN" ? "tok-123" : undefined),
    require: (key: string) => key,
  };

  it("strips the vault:// scheme", async () => {
    const resolver = new SecretCredentialResolver(secrets);
    expect(await resolver.resolve("vault://META_TOKEN")).toBe("tok-123");
  });

  it("reports an unresolvable credential as unavailable at plan time", () => {
    const resolver = new SecretCredentialResolver(secrets);
    expect(resolver.isAvailable("vault://META_TOKEN")).toBe(true);
    expect(resolver.isAvailable("vault://REVOKED")).toBe(false);
  });

  it("returns null rather than an empty credential", async () => {
    const resolver = new SecretCredentialResolver({ get: () => "", require: (k: string) => k });
    expect(await resolver.resolve("vault://X")).toBeNull();
  });
});

describe("RuntimeTransportEnvelopeFactory", () => {
  it("mints a distinct envelope on every call, never reusing a stored one", () => {
    let n = 0;
    let clock = 1000;
    const factory = new RuntimeTransportEnvelopeFactory(
      { generate: () => `req-${String((n += 1))}` } as never,
      () => (clock += 5),
    );

    const first = factory.create({ destination: "meta", eventId: "evt-1" });
    const second = factory.create({ destination: "meta", eventId: "evt-1" });

    expect(first.requestId).not.toBe(second.requestId);
    expect(second.sentAtMs).toBeGreaterThan(first.sentAtMs);
  });

  it("never places the credential in the payload or the envelope body", () => {
    const factory = new RuntimeTransportEnvelopeFactory({ generate: () => "req-1" } as never, () => 1);
    const envelope = factory.create({ destination: "meta", eventId: "e", credential: "super-secret" });
    expect(JSON.stringify(envelope)).not.toContain("super-secret");
  });
});

// ---------------------------------------------------------------------------

const baseRow = {
  tenantId: "t-1",
  eventId: "evt-1",
  dedupId: "d-1",
  eventName: "purchase",
  capturedAt: AT,
  envelope: {},
  consent: { marketing: true },
  identity: { hashStatus: "sha256" },
  attribution: null,
  versions: { pipelineVersion: 1 },
  hashStatus: "sha256",
  identityConfidence: null,
  stageHistory: [{ stage: "capture", status: "completed", at: AT.toISOString() }],
  destinationHistory: [
    { destination: "meta", destinationVersion: 1, mappingKey: "m", mappingVersion: 1, renderedPayload: { a: 1 }, status: "pending", attempts: [] },
  ],
  state: "processing",
};

describe("append-only fold", () => {
  it("applies the latest revision per destination and accumulates stages", () => {
    const record = foldRecord(baseRow as never, [
      {
        revisionSeq: 1,
        stages: [{ stage: "delivery", status: "completed", at: AT.toISOString() }],
        destinations: [
          { destination: "meta", destinationVersion: 1, mappingKey: "m", mappingVersion: 1, renderedPayload: { a: 1 }, status: "delivered", attempts: [{ attempt: 1, at: AT.toISOString(), outcome: "delivered" }] },
        ],
        state: "delivered",
        at: AT,
      },
    ] as never);

    expect(record.stageHistory).toHaveLength(2);
    expect(record.destinationHistory).toHaveLength(1);
    expect(record.destinationHistory[0]?.status).toBe("delivered");
    expect(record.state).toBe("delivered");
  });

  it("folds revisions in sequence order regardless of the order returned", () => {
    const revision = (seq: number, state: string) => ({
      revisionSeq: seq,
      stages: [],
      destinations: [],
      state,
      at: new Date(AT.getTime() + seq * 1000),
    });

    const record = foldRecord(baseRow as never, [revision(2, "delivered"), revision(1, "processing")] as never);
    expect(record.state).toBe("delivered");
  });

  it("preserves the payload digest through the fold", () => {
    const withHash = {
      ...baseRow,
      destinationHistory: [{ ...baseRow.destinationHistory[0], payloadHash: "a".repeat(64) }],
    };
    const record = foldRecord(withHash as never, []);
    expect(record.destinationHistory[0]?.payloadHash).toBe("a".repeat(64));
  });
});

describe("PrismaEventRecordStore is structurally append-only", () => {
  /** Records every Prisma method invoked, so an UPDATE anywhere is visible to the test. */
  function spyDb() {
    const calls: string[] = [];
    const model = (name: string) =>
      new Proxy(
        {},
        {
          get: (_t, prop: string) => {
            return (args: { where?: { eventId?: string } }) => {
              calls.push(`${name}.${prop}`);
              if (prop === "findFirst") return Promise.resolve(baseRow);
              if (prop === "findMany") return Promise.resolve([]);
              if (prop === "count") return Promise.resolve(0);
              void args;
              return Promise.resolve({});
            };
          },
        },
      );

    return {
      calls,
      db: { trackingEventRecord: model("record"), trackingEventRevision: model("revision") },
    };
  }

  const record = {
    eventId: "evt-1",
    dedupId: "d-1",
    tenantId: "t-1",
    eventName: "purchase",
    capturedAt: AT.toISOString(),
    envelope: {},
    consentSnapshot: {},
    identitySnapshot: {},
    hashStatus: "sha256",
    versions: {},
    stageHistory: [],
    destinationHistory: [],
    state: "processing",
    updatedAt: AT.toISOString(),
  };

  it("only ever creates — never update, upsert or delete", async () => {
    const { calls, db } = spyDb();
    const store = new PrismaEventRecordStore(db as never, { generate: () => "id-1" } as never);

    await store.append(record as never);
    await store.appendHistory({ eventId: "evt-1", state: "delivered", at: AT.toISOString() });

    const mutations = calls.filter((c) => !c.includes("find") && !c.includes("count"));
    expect(mutations).toEqual(["record.create", "revision.create"]);
    expect(calls.some((c) => c.includes("update") || c.includes("upsert") || c.includes("delete"))).toBe(false);
  });

  it("refuses to append history for an event that was never recorded", async () => {
    const db = {
      trackingEventRecord: { findFirst: () => Promise.resolve(null), create: () => Promise.resolve({}), findMany: () => Promise.resolve([]) },
      trackingEventRevision: { create: () => Promise.resolve({}), findMany: () => Promise.resolve([]), count: () => Promise.resolve(0) },
    };
    const store = new PrismaEventRecordStore(db as never, { generate: () => "id-1" } as never);

    // Synthesizing a base row here would fabricate a record with no envelope and no payload —
    // exactly the unreplayable state the append-before-deliver ordering exists to prevent.
    await expect(
      store.appendHistory({ eventId: "ghost", state: "delivered", at: AT.toISOString() }),
    ).rejects.toThrow(/no event record/);
  });
});
