import { wireCart } from "@platform/cart";
import { wireCatalog } from "@platform/catalog";
import { wireCheckout } from "@platform/checkout";
import type { AccessControl, AuditTrail, Clock, IdGenerator } from "@platform/contracts";
import type { EventSerializer } from "@platform/domain-events";
import { wireFinance } from "@platform/finance";
import type { PostingAccounts } from "@platform/finance";
import { wireFulfillment } from "@platform/fulfillment";
import { wireIdentity } from "@platform/identity";
import { wireInventory } from "@platform/inventory";
import { wireNotifications } from "@platform/notifications";
import { wireOrders } from "@platform/orders";
import { wirePayments } from "@platform/payments";
import { wirePricing } from "@platform/pricing";
import { wireReturns } from "@platform/returns";
import { wireShipping } from "@platform/shipping";
import { AllowAllAccessControl } from "./infrastructure/allow-all-access-control";
import { InMemoryAuditTrail } from "./infrastructure/in-memory-audit-trail";
import { AccessAdminController } from "./interfaces/access.admin-controller";
import { AdminGuard } from "./interfaces/admin-guard";
import { CartAdminController } from "./interfaces/cart.admin-controller";
import { CheckoutAdminController } from "./interfaces/checkout.admin-controller";
import { CustomersAdminController } from "./interfaces/customers.admin-controller";
import { FinanceAdminController } from "./interfaces/finance.admin-controller";
import { FulfillmentAdminController } from "./interfaces/fulfillment.admin-controller";
import { InventoryAdminController } from "./interfaces/inventory.admin-controller";
import { NotificationsAdminController } from "./interfaces/notifications.admin-controller";
import { OrdersAdminController } from "./interfaces/orders.admin-controller";
import { PaymentsAdminController } from "./interfaces/payments.admin-controller";
import { PricingAdminController } from "./interfaces/pricing.admin-controller";
import { ProductsAdminController } from "./interfaces/products.admin-controller";
import { ReturnsAdminController } from "./interfaces/returns.admin-controller";
import { ShippingAdminController } from "./interfaces/shipping.admin-controller";

/**
 * Chart-of-accounts references Finance's `LedgerPoster` posts commerce events to (Sprint 3.1).
 * Not named by any primary source at file-level — a documented composition-time default, held
 * here rather than invented inside the Finance package itself.
 */
const DEFAULT_FINANCE_POSTING_ACCOUNTS: PostingAccounts = {
  revenue: "4000-REVENUE",
  receivable: "1200-ACCOUNTS-RECEIVABLE",
  cogs: "5000-COGS",
  inventory: "1300-INVENTORY",
  refundContra: "4900-REFUNDS",
  expense: "6000-EXPENSES",
  cash: "1000-CASH",
  fees: "6100-FEES",
};

export interface AdminWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /**
   * RBAC decision point for every admin action (ADR-0007). Defaults to the permissive
   * `AllowAllAccessControl` until the real provider (Ory/Keto, Phase 2) is wired — swapping it is
   * a composition change only; controller signatures stay frozen.
   */
  readonly accessControl?: AccessControl;
  /**
   * Immutable audit sink for every authorization decision (ADR-0009). Defaults to the in-memory
   * trail; the production adapter appends `audit.entry.recorded` through the outbox.
   */
  readonly auditTrail?: AuditTrail;
}

export interface WiredAdmin {
  /** Products screen → Catalog. */
  readonly products: ProductsAdminController;
  /** Inventory screen → Inventory. */
  readonly inventory: InventoryAdminController;
  /** Orders screen → Orders. */
  readonly orders: OrdersAdminController;
  /** Customers screen → Identity. */
  readonly customers: CustomersAdminController;
  /** Users/Organizations/Memberships screens → Identity's Access slice (Sprint 4.1). */
  readonly access: AccessAdminController;
  /** Discounts + Coupons screens → Pricing. */
  readonly pricing: PricingAdminController;
  /** Cart screen → Cart (Sprint 4.5 — Cart's first admin-transport wiring). */
  readonly cart: CartAdminController;
  /** Checkout screen → Checkout (Sprint 4.6 — Checkout's first admin-transport wiring). */
  readonly checkout: CheckoutAdminController;
  /** Payments screen → Payments (Sprint 4.8 — Payments' first admin-transport wiring). */
  readonly payments: PaymentsAdminController;
  /** Fulfillment screen → Fulfillment (Sprint 4.9 — Fulfillment's first admin-transport wiring). */
  readonly fulfillment: FulfillmentAdminController;
  /** Shipping screen → Shipping (Sprint 4.10 — Shipping's first admin-transport wiring). */
  readonly shipping: ShippingAdminController;
  /** Returns screen → Returns (Sprint 4.11 — Returns' first admin-transport wiring). */
  readonly returns: ReturnsAdminController;
  /** Notifications screen → Notifications (Sprint 4.12 — Notifications' first admin-transport wiring). */
  readonly notifications: NotificationsAdminController;
  /** Finance screen → Finance (ADR-0024). */
  readonly finance: FinanceAdminController;
  /** Drains every wired context's outbox once; returns the total number of events published. */
  readonly drainOutbox: () => Promise<number>;
  /** Integration-event types delivered so far across all wired contexts (for demonstration/tests). */
  readonly deliveredEventTypes: readonly string[];
}

interface DrainableContext {
  readonly drainOutbox: () => Promise<number>;
  readonly deliveredEventTypes: readonly string[];
}

/**
 * Composition root for the admin application. Wires the Phase-1 admin screens (Products, Inventory,
 * Orders, Customers, Discounts/Coupons) to their owning contexts by composing each context and
 * exposing a screen-oriented facade. Framework-agnostic (no HTTP server) — an HTTP/RPC transport
 * adapter for the frozen admin UI is deferred. Adds no business behaviour; each context keeps its own
 * in-memory persistence + outbox. Serializer/id/clock are injected and shared across contexts.
 */
export function wireAdmin(deps: AdminWiringDeps): WiredAdmin {
  const catalog = wireCatalog(deps);
  const inventory = wireInventory(deps);
  const orders = wireOrders(deps);
  const identity = wireIdentity(deps);
  const pricing = wirePricing(deps);
  const finance = wireFinance({ ...deps, postingAccounts: DEFAULT_FINANCE_POSTING_ACCOUNTS });
  const cart = wireCart(deps);
  const checkout = wireCheckout(deps);
  const payments = wirePayments(deps);
  const fulfillment = wireFulfillment(deps);
  const shipping = wireShipping(deps);
  const returns = wireReturns(deps);
  const notifications = wireNotifications(deps);
  const accessControl = deps.accessControl ?? new AllowAllAccessControl();
  const auditTrail = deps.auditTrail ?? new InMemoryAuditTrail();
  const guard = new AdminGuard({ accessControl, auditTrail, clock: deps.clock });

  const contexts: readonly DrainableContext[] = [
    catalog,
    inventory,
    orders,
    identity,
    pricing,
    finance,
    cart,
    checkout,
    payments,
    fulfillment,
    shipping,
    returns,
    notifications,
  ];

  return {
    products: new ProductsAdminController({
      products: catalog.products,
      categories: catalog.categories,
      brands: catalog.brands,
      guard,
    }),
    inventory: new InventoryAdminController({
      inventory: inventory.inventory,
      warehouse: inventory.warehouse,
      guard,
    }),
    orders: new OrdersAdminController({ orders: orders.orders, guard }),
    customers: new CustomersAdminController({ customers: identity.customers, guard }),
    access: new AccessAdminController({ access: identity.access, guard }),
    pricing: new PricingAdminController({
      prices: pricing.prices,
      priceLists: pricing.priceLists,
      registry: pricing.registry,
      guard,
    }),
    finance: new FinanceAdminController({ finance: finance.finance, guard }),
    cart: new CartAdminController({ cart: cart.cart, guard }),
    checkout: new CheckoutAdminController({ checkout: checkout.checkout, guard }),
    payments: new PaymentsAdminController({ payments: payments.payments, guard }),
    fulfillment: new FulfillmentAdminController({
      fulfillment: fulfillment.fulfillment,
      guard,
    }),
    shipping: new ShippingAdminController({ shipping: shipping.shipping, guard }),
    returns: new ReturnsAdminController({ returns: returns.returns, guard }),
    notifications: new NotificationsAdminController({
      notifications: notifications.notifications,
      guard,
    }),
    drainOutbox: async () => {
      let total = 0;
      for (const context of contexts) {
        total += await context.drainOutbox();
      }
      return total;
    },
    get deliveredEventTypes(): readonly string[] {
      return contexts.flatMap((context) => [...context.deliveredEventTypes]);
    },
  };
}
