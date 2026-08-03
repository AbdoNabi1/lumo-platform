import { describe, expect, it } from "vitest";
import type { Clock, IdGenerator } from "@platform/contracts";
import { createPrismaClient, PrismaOutboxStore, PrismaUnitOfWork } from "@platform/db";
import { UniqueEntityId } from "@platform/domain";
import { InMemoryEventSerializer } from "@platform/domain-events/testing";
import { OutboxWriter, rootEventContext } from "@platform/messaging";
import { ConcurrencyError } from "@platform/utils";
import { Account } from "../domain/account";
import { AccountType } from "../domain/value-objects/account-type";
import { Currency } from "../domain/value-objects/currency";
import { LedgerPoster } from "../services/ledger-poster";
import { Money } from "@platform/domain";
import { FinanceEventTranslator } from "./finance-event-translator";
import {
  PrismaAccountRepository,
  PrismaJournalRepository,
} from "./prisma-finance-repositories";

/**
 * Integration suite for the Finance Prisma adapters (Sprint 3.1 M7; follows the Sprint-2.2 reference
 * pattern). Requires a real PostgreSQL with the finance migration applied:
 *
 *   DATABASE_URL_TEST=postgresql://lumo:lumo@localhost:5432/lumo_test pnpm --filter @platform/finance test
 *
 * HONESTLY GATED: without `DATABASE_URL_TEST` the suite is skipped — never faked. This host has no
 * database (PROJECT_STATE); first execution happens on the first Docker-capable session after the
 * `finance` migration is deployed.
 */
const databaseUrl = process.env["DATABASE_URL_TEST"];

function must<T>(r: { ok: boolean; value?: T }): T {
  if (!r.ok || r.value === undefined) throw new Error("test setup: invalid VO");
  return r.value;
}

describe.runIf(Boolean(databaseUrl))("Prisma finance repositories (integration)", () => {
  const clock: Clock = { now: () => new Date("2026-07-15T00:00:00.000Z") };
  const ids: IdGenerator = { generate: () => crypto.randomUUID() };
  const tenantId = "tenant-itest";

  function wire() {
    const prisma = createPrismaClient({ url: databaseUrl, logQueries: false } as Parameters<
      typeof createPrismaClient
    >[0]);
    const outbox = new OutboxWriter({
      store: new PrismaOutboxStore(prisma),
      translator: new FinanceEventTranslator(),
      serializer: new InMemoryEventSerializer(),
      clock,
      producer: "finance",
    });
    const context = rootEventContext(ids, tenantId);
    const deps = { prisma, outbox, context, tenantId };
    return {
      prisma,
      accounts: new PrismaAccountRepository(deps),
      journals: new PrismaJournalRepository(deps),
      unitOfWork: new PrismaUnitOfWork(prisma),
    };
  }

  it("persists an account and reads it back", async () => {
    const h = wire();
    const account = Account.create(UniqueEntityId.from(crypto.randomUUID()), {
      code: `1000-${crypto.randomUUID().slice(0, 8)}`,
      name: "Cash",
      type: must(AccountType.create("asset")),
      currency: must(Currency.create("USD")),
    });
    await h.unitOfWork.run(async (tx) => {
      await h.accounts.save(account, tx);
    });
    const back = await h.accounts.findById(account.id.toString());
    expect(back?.code).toBe(account.code);
    expect(back?.type.value).toBe("asset");
  });

  it("appends a balanced journal with its lines and re-derives entries", async () => {
    const h = wire();
    const journal = LedgerPoster.post(
      UniqueEntityId.from(crypto.randomUUID()),
      {
        reference: `SALE-${crypto.randomUUID().slice(0, 8)}`,
        currency: "USD",
        occurredAt: clock.now(),
        legs: LedgerPoster.saleLegs(
          { receivable: "cash", revenue: "rev", taxPayable: "tax" },
          must(Money.create(1000, "USD")),
          must(Money.create(140, "USD")),
        ),
      },
      crypto.randomUUID(),
      clock.now(),
    );
    await h.unitOfWork.run(async (tx) => {
      await h.journals.append(journal, tx);
    });
    const entries = await h.journals.listEntries();
    const total = entries
      .filter((e) => e.direction === "debit")
      .reduce((sum, e) => sum + e.amount.amountMinor, 0);
    expect(total).toBeGreaterThanOrEqual(1140);
  });

  it("enforces optimistic concurrency on account update", async () => {
    const h = wire();
    const account = Account.create(UniqueEntityId.from(crypto.randomUUID()), {
      code: `2000-${crypto.randomUUID().slice(0, 8)}`,
      name: "Loan",
      type: must(AccountType.create("liability")),
      currency: must(Currency.create("USD")),
    });
    await h.unitOfWork.run((tx) => h.accounts.save(account, tx));
    const loaded = await h.accounts.findById(account.id.toString());
    loaded!.rename("Loan A");
    await h.unitOfWork.run((tx) => h.accounts.save(loaded!, tx));
    // Re-saving the stale (version 1) aggregate again must trip the version guard.
    loaded!.rename("Loan B");
    await expect(h.unitOfWork.run((tx) => h.accounts.save(loaded!, tx))).rejects.toBeInstanceOf(
      ConcurrencyError,
    );
  });
});
