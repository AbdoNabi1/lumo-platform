import { describe, expect, it } from "vitest";
import { Money, UniqueEntityId } from "@platform/domain";
import type { AccountTypeValue } from "../domain/value-objects/account-type";
import type { LedgerEntry } from "../domain/value-objects/ledger-entry";
import { LedgerPoster } from "../services/ledger-poster";
import { InMemoryReadModelStore, ReadModelKeys } from "./read-model-store";
import { FinanceProjectionService } from "./projection-service";
import { CashFlowReadModelProjector } from "./cashflow-cogs-inventory";
import { CashFlowProjector } from "../services/cash-flow-projector";
import { GetReadModel, ListReadModel } from "../application/read-model.queries";
import { InMemorySecurity } from "../infrastructure/in-memory-security";
import type { ProfitReadModel } from "./revenue-profit-margin";
import type { FinancialHealthReadModel } from "./financial-health";

function must<T>(r: { ok: boolean; value?: T }): T {
  if (!r.ok || r.value === undefined) throw new Error("invalid fixture");
  return r.value;
}
function money(minor: number, currency = "USD"): Money {
  return must(Money.create(minor, currency));
}
const AT = new Date("2026-07-15T00:00:00.000Z");
const SUBJECT = "user-cfo";

const TYPES: Record<string, AccountTypeValue> = {
  cash: "asset",
  revenue: "revenue",
  tax: "liability",
  cogs: "cogs",
  inventory: "asset",
};
const accountTypeOf = (ref: string): AccountTypeValue => {
  const t = TYPES[ref];
  if (t === undefined) throw new Error(`unknown ${ref}`);
  return t;
};

function ledger(): LedgerEntry[] {
  const sale = LedgerPoster.post(
    UniqueEntityId.from("j1"),
    {
      reference: "SALE-1",
      currency: "USD",
      occurredAt: AT,
      legs: LedgerPoster.saleLegs({ receivable: "cash", revenue: "revenue", taxPayable: "tax" }, money(1000), money(140)),
    },
    "e1",
    AT,
  );
  const cogs = LedgerPoster.post(
    UniqueEntityId.from("j2"),
    {
      reference: "COGS-1",
      currency: "USD",
      occurredAt: AT,
      legs: LedgerPoster.cogsLegs({ cogs: "cogs", inventory: "inventory" }, money(400)),
    },
    "e2",
    AT,
  );
  return [...sale.toLedgerEntries(), ...cogs.toLedgerEntries()];
}

describe("FinanceProjectionService (CQRS read side)", () => {
  it("materialises profit + margin read models from the ledger", async () => {
    const store = new InMemoryReadModelStore();
    const projector = new FinanceProjectionService(store);
    const result = await projector.projectStatements({
      dimension: "total",
      dimensionRef: "all",
      periodKey: "2026-07",
      currency: "USD",
      entries: ledger(),
      accountTypeOf,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.profit.grossProfitMinor).toBe(600);
      expect(result.value.profit.netProfitMinor).toBe(600);
      expect(result.value.margin.netRevenueMinor).toBe(1000);
    }
  });

  it("is read back through the query side (finance:read), and rebuild is idempotent", async () => {
    const store = new InMemoryReadModelStore();
    const projector = new FinanceProjectionService(store);
    const input = {
      dimension: "total" as const,
      dimensionRef: "all",
      periodKey: "2026-07",
      currency: "USD",
      entries: ledger(),
      accountTypeOf,
    };
    await projector.projectStatements(input);
    await projector.projectStatements(input); // rebuild — must not duplicate

    const security = new InMemorySecurity();
    const get = new GetReadModel<ProfitReadModel>({ store, security });
    const key = ReadModelKeys.dimensionKey("total", "all", "2026-07");
    const read = await get.execute({ subject: SUBJECT, model: ReadModelKeys.profit, key });
    expect(read.ok && read.value.grossProfitMinor).toBe(600);

    const list = new ListReadModel<ProfitReadModel>({ store, security });
    const all = await list.execute({ subject: SUBJECT, model: ReadModelKeys.profit });
    expect(all.ok && all.value).toHaveLength(1); // rebuilt in place, not appended
  });

  it("missing read model fails closed with NotFound", async () => {
    const store = new InMemoryReadModelStore();
    const get = new GetReadModel<ProfitReadModel>({ store, security: new InMemorySecurity() });
    const read = await get.execute({ subject: SUBJECT, model: ReadModelKeys.profit, key: "nope" });
    expect(read.ok).toBe(false);
  });

  it("query side denies a subject without finance:read", async () => {
    const store = new InMemoryReadModelStore();
    const denied = new InMemorySecurity({ grants: { "finance:read": new Set<string>() } });
    const get = new GetReadModel<ProfitReadModel>({ store, security: denied });
    const read = await get.execute({ subject: SUBJECT, model: ReadModelKeys.profit, key: "any" });
    expect(read.ok).toBe(false);
  });

  it("rolls up financial health from projected profit + cash flow", async () => {
    const store = new InMemoryReadModelStore();
    const projector = new FinanceProjectionService(store);
    const projected = await projector.projectStatements({
      dimension: "total",
      dimensionRef: "all",
      periodKey: "2026-07",
      currency: "USD",
      entries: ledger(),
      accountTypeOf,
    });
    if (!projected.ok) throw new Error("projection failed");
    const cashFlow = CashFlowReadModelProjector.project(
      "2026-07",
      CashFlowProjector.project([{ bucket: "cash_in", amount: money(1140) }], "USD"),
    );
    const health = await projector.projectFinancialHealth("2026-07", projected.value.profit, cashFlow, null);
    expect(health.ok).toBe(true);
    if (health.ok) {
      expect(health.value.isProfitable).toBe(true);
      expect(health.value.isCashPositive).toBe(true);
    }

    const security = new InMemorySecurity();
    const get = new GetReadModel<FinancialHealthReadModel>({ store, security });
    const read = await get.execute({ subject: SUBJECT, model: ReadModelKeys.financialHealth, key: "2026-07" });
    expect(read.ok && read.value.netProfitMinor).toBe(600);
  });
});
