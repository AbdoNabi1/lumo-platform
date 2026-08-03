import { describe, expect, it } from "vitest";
import {
  InMemoryReadModelStore,
  ReadModelCursor,
  clampLimit,
  paginateRows,
  READ_MODEL_PAGE_DEFAULT,
  READ_MODEL_PAGE_MAX,
} from "./read-model-store";

interface Row {
  readonly dimension: string;
  readonly periodKey: string;
  readonly grossProfitMinor: number;
}

const ROWS: Row[] = [
  { dimension: "product", periodKey: "2026-05", grossProfitMinor: 300 },
  { dimension: "product", periodKey: "2026-06", grossProfitMinor: 100 },
  { dimension: "product", periodKey: "2026-07", grossProfitMinor: 200 },
  { dimension: "store", periodKey: "2026-07", grossProfitMinor: 999 },
];

describe("clampLimit + ReadModelCursor", () => {
  it("clamps limit to [1, MAX] and defaults when absent", () => {
    expect(clampLimit(undefined)).toBe(READ_MODEL_PAGE_DEFAULT);
    expect(clampLimit(0)).toBe(1);
    expect(clampLimit(10_000)).toBe(READ_MODEL_PAGE_MAX);
    expect(clampLimit(25)).toBe(25);
  });

  it("encodes/decodes an opaque forward cursor", () => {
    expect(ReadModelCursor.decode(ReadModelCursor.encode(40))).toBe(40);
    expect(ReadModelCursor.decode(undefined)).toBe(0);
    expect(ReadModelCursor.decode("garbage")).toBe(0);
  });
});

describe("paginateRows (filter → sort → cursor pagination)", () => {
  it("filters on equality of a top-level field", () => {
    const page = paginateRows(ROWS, { filter: { dimension: "product" } });
    expect(page.total).toBe(3);
    expect(page.items.every((r) => r.dimension === "product")).toBe(true);
  });

  it("sorts ascending and descending", () => {
    const asc = paginateRows(ROWS, { filter: { dimension: "product" }, sort: "grossProfitMinor", order: "asc" });
    expect(asc.items.map((r) => r.grossProfitMinor)).toEqual([100, 200, 300]);
    const desc = paginateRows(ROWS, { filter: { dimension: "product" }, sort: "grossProfitMinor", order: "desc" });
    expect(desc.items.map((r) => r.grossProfitMinor)).toEqual([300, 200, 100]);
  });

  it("paginates by cursor and reports nextCursor/total", () => {
    const first = paginateRows(ROWS, { sort: "grossProfitMinor", order: "asc", limit: 2 });
    expect(first.items.map((r) => r.grossProfitMinor)).toEqual([100, 200]);
    expect(first.total).toBe(4);
    expect(first.nextCursor).not.toBeNull();

    const second = paginateRows(ROWS, {
      sort: "grossProfitMinor",
      order: "asc",
      limit: 2,
      cursor: first.nextCursor ?? undefined,
    });
    expect(second.items.map((r) => r.grossProfitMinor)).toEqual([300, 999]);
    expect(second.nextCursor).toBeNull(); // last page
  });
});

describe("InMemoryReadModelStore.query", () => {
  it("materialises put rows and queries them with pagination", async () => {
    const store = new InMemoryReadModelStore();
    for (const row of ROWS) {
      await store.put("profit", `${row.dimension}:${row.periodKey}`, row);
    }
    const page = await store.query<Row>("profit", { filter: { dimension: "product" }, sort: "grossProfitMinor", limit: 2 });
    expect(page.ok).toBe(true);
    if (page.ok) {
      expect(page.value.total).toBe(3);
      expect(page.value.items).toHaveLength(2);
      expect(page.value.items[0]?.grossProfitMinor).toBe(100);
      expect(page.value.nextCursor).not.toBeNull();
    }
  });

  it("returns an empty page for an unknown model", async () => {
    const store = new InMemoryReadModelStore();
    const page = await store.query<Row>("nothing", {});
    expect(page.ok && page.value).toEqual({ items: [], nextCursor: null, total: 0 });
  });
});
