/**
 * The dashboard's data contract.
 *
 * Every widget except Recent Orders reads from `DashboardData` and nothing else — no component
 * holds its own figures. That makes connecting a real reporting backend for the rest of the page a
 * change to `getDashboardData()` alone. Recent Orders is the first exception: it is real (`GET
 * /orders`, `@/data/recent-orders`) and fetched independently, in its own Suspense boundary with
 * its own loading/empty/error/unauthorized states, rather than folded into this blob.
 *
 * `provenance` is deliberately part of the payload: the surface tells the operator where its
 * numbers came from. No reporting backend is wired into the KPIs/sales/products/channels sections
 * yet, so this always returns `"demo"` and the UI says so plainly. It must never return `"live"`
 * for figures that were not actually fetched.
 */

export type DataProvenance = "live" | "demo";

/** Money is carried in minor units, matching the platform's `Money` kernel type. */
export interface MoneyAmount {
  readonly amountMinor: number;
  readonly currency: string;
}

export type KpiId = "revenue" | "orders" | "averageOrderValue" | "conversionRate";

export interface Kpi {
  readonly id: KpiId;
  /** Fraction change vs the comparison period (0.182 = +18.2%). */
  readonly delta: number;
  /** Normalised 0–1 sparkline samples, oldest first. */
  readonly trend: readonly number[];
}

export interface MoneyKpi extends Kpi {
  readonly kind: "money";
  readonly value: MoneyAmount;
}

export interface CountKpi extends Kpi {
  readonly kind: "count";
  readonly value: number;
}

export interface RateKpi extends Kpi {
  readonly kind: "rate";
  /** Fraction, not percentage points (0.0234 = 2.34%). */
  readonly value: number;
}

export type DashboardKpi = MoneyKpi | CountKpi | RateKpi;

export interface SalesPoint {
  readonly date: string;
  readonly revenue: MoneyAmount;
  readonly orders: number;
}

export type OrderStatus = "paid" | "processing" | "refunded";

export interface RecentOrder {
  readonly id: string;
  readonly reference: string;
  readonly customerName: string;
  readonly customerInitials: string;
  readonly minutesAgo: number;
  readonly status: OrderStatus;
  readonly total: MoneyAmount;
}

export type StockState =
  | { readonly kind: "in-stock" }
  | { readonly kind: "low"; readonly available: number }
  | { readonly kind: "out-of-stock" };

export interface TopProduct {
  readonly id: string;
  readonly name: string;
  readonly unitsSold: number;
  readonly revenue: MoneyAmount;
  readonly views: number;
  /** Fraction (0.0665 = 6.65%). */
  readonly conversion: number;
  readonly stock: StockState;
}

export type ChannelId = "onlineStore" | "mobileApp" | "marketplace" | "retailStore" | "other";

export interface ChannelShare {
  readonly id: ChannelId;
  readonly revenue: MoneyAmount;
  /** Fraction of total revenue (0.564 = 56.4%). */
  readonly share: number;
}

export interface DashboardPeriod {
  readonly startIso: string;
  readonly endIso: string;
  readonly comparisonStartIso: string;
  readonly comparisonEndIso: string;
}

/**
 * Recent orders are deliberately NOT part of this payload — they come from the real `GET /orders`
 * endpoint via `@/data/recent-orders`, rendered in their own Suspense boundary with their own
 * loading/empty/error/unauthorized states (`components/dashboard/recent-orders-section.tsx`).
 * Bundling them back into one demo-or-nothing blob would force the whole page to share a single
 * `provenance`, which stopped being true the moment one section became real.
 */
export interface DashboardData {
  readonly provenance: DataProvenance;
  readonly currency: string;
  readonly period: DashboardPeriod;
  readonly kpis: readonly DashboardKpi[];
  readonly sales: readonly SalesPoint[];
  readonly topProducts: readonly TopProduct[];
  readonly channels: readonly ChannelShare[];
  readonly totalChannelRevenue: MoneyAmount;
}

const CURRENCY = "USD";
const usd = (amountMinor: number): MoneyAmount => ({ amountMinor, currency: CURRENCY });

const SALES: readonly SalesPoint[] = [
  { date: "2025-05-12", revenue: usd(4_150_000), orders: 231 },
  { date: "2025-05-13", revenue: usd(5_890_000), orders: 342 },
  { date: "2025-05-14", revenue: usd(3_820_000), orders: 268 },
  { date: "2025-05-15", revenue: usd(4_523_000), orders: 520 },
  { date: "2025-05-16", revenue: usd(2_940_000), orders: 297 },
  { date: "2025-05-17", revenue: usd(6_210_000), orders: 445 },
  { date: "2025-05-18", revenue: usd(5_140_000), orders: 611 },
];

const DEMO: DashboardData = {
  provenance: "demo",
  currency: CURRENCY,
  period: {
    startIso: "2025-05-12",
    endIso: "2025-05-18",
    comparisonStartIso: "2025-05-05",
    comparisonEndIso: "2025-05-11",
  },
  kpis: [
    {
      id: "revenue",
      kind: "money",
      value: usd(12_834_000),
      delta: 0.182,
      trend: [0.35, 0.52, 0.3, 0.42, 0.24, 0.68, 0.86],
    },
    {
      id: "orders",
      kind: "count",
      value: 1_482,
      delta: 0.124,
      trend: [0.3, 0.45, 0.24, 0.6, 0.36, 0.55, 0.82],
    },
    {
      id: "averageOrderValue",
      kind: "money",
      value: usd(8_664),
      delta: 0.086,
      trend: [0.4, 0.36, 0.5, 0.46, 0.58, 0.52, 0.74],
    },
    {
      id: "conversionRate",
      kind: "rate",
      value: 0.0234,
      delta: 0.061,
      trend: [0.28, 0.4, 0.34, 0.5, 0.44, 0.62, 0.78],
    },
  ],
  sales: SALES,
  topProducts: [
    {
      id: "prd_chair_pro",
      name: "Lumo Chair Pro",
      unitsSold: 254,
      revenue: usd(2_540_000),
      views: 3_820,
      conversion: 0.0665,
      stock: { kind: "low", available: 8 },
    },
    {
      id: "prd_desk_lamp",
      name: "Lumo Desk Lamp",
      unitsSold: 198,
      revenue: usd(1_584_000),
      views: 2_940,
      conversion: 0.0518,
      stock: { kind: "in-stock" },
    },
    {
      id: "prd_shelf",
      name: "Lumo Shelf",
      unitsSold: 176,
      revenue: usd(1_408_000),
      views: 2_110,
      conversion: 0.0622,
      stock: { kind: "in-stock" },
    },
    {
      id: "prd_sofa",
      name: "Lumo Sofa 2-Seater",
      unitsSold: 142,
      revenue: usd(2_130_000),
      views: 1_890,
      conversion: 0.0751,
      stock: { kind: "low", available: 5 },
    },
    {
      id: "prd_coffee_table",
      name: "Lumo Coffee Table",
      unitsSold: 118,
      revenue: usd(944_000),
      views: 1_450,
      conversion: 0.049,
      stock: { kind: "out-of-stock" },
    },
  ],
  channels: [
    { id: "onlineStore", revenue: usd(7_234_000), share: 0.564 },
    { id: "mobileApp", revenue: usd(2_852_000), share: 0.222 },
    { id: "marketplace", revenue: usd(1_785_000), share: 0.139 },
    { id: "retailStore", revenue: usd(643_000), share: 0.05 },
    { id: "other", revenue: usd(320_000), share: 0.025 },
  ],
  totalChannelRevenue: usd(12_834_000),
};

/**
 * Resolve the dashboard payload.
 *
 * Async by design: the signature does not change when a real reporting source is wired in
 * behind it (Reporting/Analytics over HTTP, a server action, whatever it turns out to be).
 * Until then this returns clearly-labelled sample data.
 */
export async function getDashboardData(): Promise<DashboardData> {
  return Promise.resolve(DEMO);
}
