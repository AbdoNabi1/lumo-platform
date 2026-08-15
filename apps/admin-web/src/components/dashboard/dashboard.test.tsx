import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { DashboardHeader } from "./dashboard-header";
import { KpiCard } from "./kpi-card";
import { RecentOrders } from "./recent-orders";
import { SalesByChannel } from "./sales-by-channel";
import { SalesOverview } from "./sales-overview";
import { TopProducts } from "./top-products";
import { getDashboardData, type DashboardData, type RecentOrder } from "@/data/dashboard";
import { en } from "@/messages/en";
import { ar } from "@/messages/ar";

/**
 * Dashboard widgets, tested for the two things a redesign can quietly break: that they
 * render whatever the data source gives them (rather than baking figures in), and that
 * the accessible reading of each widget is complete without relying on colour or shape.
 */

let data: DashboardData;

async function load(): Promise<DashboardData> {
  data ??= await getDashboardData();
  return data;
}

describe("DashboardHeader", () => {
  it("names the page once, at level 1", () => {
    render(
      <DashboardHeader t={en} userName="Abdullah" rangeLabel="May 12 – 18" provenance="live" />,
    );
    expect(screen.getByRole("heading", { level: 1, name: en.header.title })).toBeInTheDocument();
  });

  it("labels demo figures as demo figures", () => {
    render(
      <DashboardHeader t={en} userName="Abdullah" rangeLabel="May 12 – 18" provenance="demo" />,
    );
    expect(screen.getByText(en.data.demoBadge)).toBeInTheDocument();
  });

  it("does not claim demo data when the figures are live", () => {
    render(
      <DashboardHeader t={en} userName="Abdullah" rangeLabel="May 12 – 18" provenance="live" />,
    );
    expect(screen.queryByText(en.data.demoBadge)).not.toBeInTheDocument();
  });
});

describe("KpiCard", () => {
  it("renders the value supplied by the data source, formatted for the locale", async () => {
    const dashboard = await load();
    const revenue = dashboard.kpis.find((kpi) => kpi.id === "revenue");
    expect(revenue).toBeDefined();
    if (revenue === undefined) return;

    render(<KpiCard kpi={revenue} t={en} locale="en" comparisonLabel="May 5 – 11" />);
    expect(screen.getByRole("heading", { name: en.kpi.totalRevenue })).toBeInTheDocument();
    expect(screen.getByText("$128,340.00")).toBeInTheDocument();
  });

  it("states the delta's direction in text, not only in colour", async () => {
    const dashboard = await load();
    const revenue = dashboard.kpis.find((kpi) => kpi.id === "revenue");
    if (revenue === undefined) throw new Error("revenue KPI missing");

    render(<KpiCard kpi={revenue} t={en} locale="en" comparisonLabel="May 5 – 11" />);
    expect(screen.getByText("+18.2%")).toBeInTheDocument();
  });

  it("formats the same KPI differently under Arabic", async () => {
    const dashboard = await load();
    const revenue = dashboard.kpis.find((kpi) => kpi.id === "revenue");
    if (revenue === undefined) throw new Error("revenue KPI missing");

    render(<KpiCard kpi={revenue} t={ar} locale="ar" comparisonLabel="٥ – ١١ مايو" />);
    expect(screen.getByRole("heading", { name: ar.kpi.totalRevenue })).toBeInTheDocument();
    expect(screen.queryByText("$128,340.00")).not.toBeInTheDocument();
  });
});

describe("SalesOverview", () => {
  it("exposes the chart as a labelled image", async () => {
    const dashboard = await load();
    render(
      <SalesOverview points={dashboard.sales} t={en} locale="en" currency={dashboard.currency} />,
    );
    expect(screen.getByRole("img", { name: en.sales.chartLabel })).toBeInTheDocument();
  });

  it("also states every plotted point in words, so the chart is readable without sight", async () => {
    const dashboard = await load();
    const { container } = render(
      <SalesOverview points={dashboard.sales} t={en} locale="en" currency={dashboard.currency} />,
    );
    const readings = container.querySelectorAll("ul.sr-only li");
    expect(readings.length).toBe(dashboard.sales.length);
  });
});

describe("RecentOrders", () => {
  // Fixture data, not `dashboard.recentOrders` — Recent Orders is sourced from the real `GET
  // /orders` endpoint now (`@/data/recent-orders`), not the demo `DashboardData` blob this
  // component's own tests otherwise pull from. The component itself is unchanged: still a pure
  // presentational list of `RecentOrder`s.
  const orders: RecentOrder[] = [
    {
      id: "order-1",
      reference: "#ORD-1",
      customerName: "Customer AB12CD",
      customerInitials: "AB",
      minutesAgo: 2,
      status: "paid",
      total: { amountMinor: 1_290_0, currency: "USD" },
    },
    {
      id: "order-2",
      reference: "#ORD-2",
      customerName: "Customer EF34GH",
      customerInitials: "EF",
      minutesAgo: 120,
      status: "refunded",
      total: { amountMinor: 5_900, currency: "USD" },
    },
  ];

  it("lists every order with its reference and status", () => {
    render(<RecentOrders orders={orders} t={en} locale="en" />);

    for (const order of orders) {
      expect(screen.getByText(order.reference)).toBeInTheDocument();
    }
    expect(screen.getAllByText(en.recentOrders.paid).length).toBeGreaterThan(0);
    expect(screen.getByText(en.recentOrders.refunded)).toBeInTheDocument();
  });

  it("shows a live indicator only when explicitly marked live", () => {
    render(<RecentOrders orders={orders} t={en} locale="en" live />);
    expect(screen.getByText(en.recentOrders.liveBadge)).toBeInTheDocument();
  });
});

describe("TopProducts", () => {
  it("renders a real table with a labelled scroll region and row headers", async () => {
    const dashboard = await load();
    render(<TopProducts products={dashboard.topProducts} t={en} locale="en" />);

    const region = screen.getByRole("region", { name: en.topProducts.tableLabel });
    expect(region).toHaveAttribute("tabindex", "0");

    const table = within(region).getByRole("table");
    expect(within(table).getAllByRole("rowheader")).toHaveLength(dashboard.topProducts.length);
  });

  it("states stock level as text rather than colour alone", async () => {
    const dashboard = await load();
    render(<TopProducts products={dashboard.topProducts} t={en} locale="en" />);
    expect(screen.getByText(en.topProducts.outOfStock)).toBeInTheDocument();
    expect(screen.getAllByText(en.topProducts.inStock).length).toBeGreaterThan(0);
  });
});

describe("SalesByChannel", () => {
  it("repeats every slice of the donut in a text legend", async () => {
    const dashboard = await load();
    render(
      <SalesByChannel
        channels={dashboard.channels}
        total={dashboard.totalChannelRevenue}
        t={en}
        locale="en"
      />,
    );

    for (const label of [
      en.channels.onlineStore,
      en.channels.mobileApp,
      en.channels.marketplace,
      en.channels.retailStore,
      en.channels.other,
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }
  });

  it("hides the decorative donut from assistive technology", async () => {
    const dashboard = await load();
    const { container } = render(
      <SalesByChannel
        channels={dashboard.channels}
        total={dashboard.totalChannelRevenue}
        t={en}
        locale="en"
      />,
    );
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });
});
