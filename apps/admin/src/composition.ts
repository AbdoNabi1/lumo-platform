import { wireAnalytics } from "@platform/analytics";
import { wireAutomation } from "@platform/automation";
import { wireCart } from "@platform/cart";
import { wireCatalog, type CategoryController, type CollectionController, type ProductController } from "@platform/catalog";
import type { InventoryController } from "@platform/inventory";
import type { PriceController } from "@platform/pricing";
import { wireCheckout } from "@platform/checkout";
import { wireComponents } from "@platform/components";
import { wireContent } from "@platform/content";
import { wireExperience } from "@platform/experience";
import { wireExperimentation } from "@platform/experimentation";
import { wireFeatureFlags } from "@platform/feature-flags-service";
import { wireFeatureRegistry } from "@platform/feature-registry";
import { wireLicensing } from "@platform/licensing";
import { wireLocalization } from "@platform/localization";
import { wireMediaLibrary } from "@platform/media";
import { wirePages } from "@platform/pages";
import { wirePlatformConsole } from "@platform/platform-console";
import { wireReporting } from "@platform/reporting";
import { wireSecurity } from "@platform/security";
import { wireSeo } from "@platform/seo";
import { wireTenancy } from "@platform/tenancy";
import { wireTheme } from "@platform/theme";
import type { AccessControl, AuditTrail, Clock, IdGenerator } from "@platform/contracts";
import { wireCoupons } from "@platform/coupons";
import { wireCustomer360 } from "@platform/customer-360";
import type { EventSerializer } from "@platform/domain-events";
import { wireFinance } from "@platform/finance";
import { wireLoyalty } from "@platform/loyalty";
import { wirePromotions } from "@platform/promotions";
import { wireRecommendations } from "@platform/recommendations";
import { wireReviews } from "@platform/reviews";
import { wireSearch } from "@platform/search";
import { wireWishlist } from "@platform/wishlist";
import { wireFulfillment } from "@platform/fulfillment";
import { wireIdentity } from "@platform/identity";
import { wireInventory } from "@platform/inventory";
import { wireNotifications } from "@platform/notifications";
import { wireOrders, type OrdersWiringDeps } from "@platform/orders";
import { wirePayments } from "@platform/payments";
import { wirePricing } from "@platform/pricing";
import { wireReturns } from "@platform/returns";
import { wireShipping } from "@platform/shipping";
import { AllowAllAccessControl } from "./infrastructure/allow-all-access-control";
import {
  RealInventoryValidationPort,
  RealOrdersNotificationPort,
  RealPricingValidationPort,
  RealPromotionsPort,
  RealPromotionValidationPort,
  RealShippingCalculationPort,
  RealShippingRequestPort,
  RealTaxCalculationPort,
} from "./infrastructure/cross-context-ports";
import { InMemoryAuditTrail } from "./infrastructure/in-memory-audit-trail";
import { AccessAdminController } from "./interfaces/access.admin-controller";
import { AnalyticsAdminController } from "./interfaces/analytics.admin-controller";
import { AdminGuard } from "./interfaces/admin-guard";
import { AutomationAdminController } from "./interfaces/automation.admin-controller";
import { CartAdminController } from "./interfaces/cart.admin-controller";
import { ComponentsAdminController } from "./interfaces/components.admin-controller";
import { ContentAdminController } from "./interfaces/content.admin-controller";
import { ExperienceAdminController } from "./interfaces/experience.admin-controller";
import { LicensingAdminController } from "./interfaces/licensing.admin-controller";
import { LocalizationAdminController } from "./interfaces/localization.admin-controller";
import { MediaLibraryAdminController } from "./interfaces/media-library.admin-controller";
import { TenancyAdminController } from "./interfaces/tenancy.admin-controller";
import { PagesAdminController } from "./interfaces/pages.admin-controller";
import { PlatformConsoleAdminController } from "./interfaces/platform-console.admin-controller";
import { SeoAdminController } from "./interfaces/seo.admin-controller";
import { ThemeAdminController } from "./interfaces/theme.admin-controller";
import { ExperimentationAdminController } from "./interfaces/experimentation.admin-controller";
import { FeatureFlagsAdminController } from "./interfaces/feature-flags.admin-controller";
import { FeatureRegistryAdminController } from "./interfaces/feature-registry.admin-controller";
import { ReportingAdminController } from "./interfaces/reporting.admin-controller";
import { CheckoutAdminController } from "./interfaces/checkout.admin-controller";
import { CouponsAdminController } from "./interfaces/coupons.admin-controller";
import { FulfillmentAdminController } from "./interfaces/fulfillment.admin-controller";
import { LoyaltyAdminController } from "./interfaces/loyalty.admin-controller";
import { PromotionsAdminController } from "./interfaces/promotions.admin-controller";
import { RecommendationsAdminController } from "./interfaces/recommendations.admin-controller";
import { ReviewsAdminController } from "./interfaces/reviews.admin-controller";
import { SearchAdminController } from "./interfaces/search.admin-controller";
import { WishlistAdminController } from "./interfaces/wishlist.admin-controller";
import { PaymentsAdminController } from "./interfaces/payments.admin-controller";
import { ReturnsAdminController } from "./interfaces/returns.admin-controller";
import { ShippingAdminController } from "./interfaces/shipping.admin-controller";
import { CustomersAdminController } from "./interfaces/customers.admin-controller";
import { Customer360AdminController } from "./interfaces/customer-360.admin-controller";
import { FinanceAdminController } from "./interfaces/finance.admin-controller";
import { InventoryAdminController } from "./interfaces/inventory.admin-controller";
import { NotificationsAdminController } from "./interfaces/notifications.admin-controller";
import { OrdersAdminController } from "./interfaces/orders.admin-controller";
import { PricingAdminController } from "./interfaces/pricing.admin-controller";
import { ProductsAdminController } from "./interfaces/products.admin-controller";
import { SecurityAdminController } from "./interfaces/security.admin-controller";

export interface AdminWiringDeps {
  readonly serializer: EventSerializer;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /**
   * RBAC decision point for every admin action (ADR-0007). Omitted ⇒ the permissive
   * `AllowAllAccessControl`, but ONLY when {@link appEnv} is `"local"` (Phase 9 hardening) —
   * swapping in the real provider (Ory/Keto) is a composition change only; controller signatures
   * stay frozen.
   */
  readonly accessControl?: AccessControl;
  /**
   * Immutable audit sink for every authorization decision (ADR-0009). Omitted ⇒ the in-memory
   * trail, but ONLY when {@link appEnv} is `"local"` (Phase 9 hardening); the production adapter
   * appends `audit.entry.recorded` through the outbox.
   */
  readonly auditTrail?: AuditTrail;
  /**
   * Declares which environment this composition is running in (Phase 9 hardening — mirrors
   * `apps/runtime/src/config.ts`'s own `APP_ENV`-gated requirements, e.g. for `KETO_READ_URL`).
   * Only `"local"` permits {@link accessControl}/{@link auditTrail} to fall back to their permissive
   * in-memory defaults; any other value, or omitting this field entirely, REQUIRES both to be
   * supplied explicitly — `wireAdmin` throws otherwise. Defaulting the *absence* of this field to
   * "permissive" would silently reintroduce the exact foot-gun this field exists to close (a future
   * caller who simply forgets to wire real auth), so omission is treated as the strict case, not
   * the lenient one.
   */
  readonly appEnv?: "local" | "development" | "staging" | "production";
  /**
   * Production persistence, threaded to the Orders slice (Phase 6A / G-39); absent ⇒ in-memory.
   * Typed via `@platform/orders` so this app needs no direct `@platform/db` dependency.
   */
  readonly prisma?: OrdersWiringDeps["prisma"];
  readonly tenantId?: OrdersWiringDeps["tenantId"];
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
  /** Users / Organizations / Members screens → Identity access domain (Sprint 4.1). */
  readonly access: AccessAdminController;
  /** Cart operations → Cart (Sprint 4.5; storefront-facing, exposed via the admin transport). */
  readonly cart: CartAdminController;
  /** Checkout orchestration → Checkout (Sprint 4.6; exposed via the admin transport). */
  readonly checkout: CheckoutAdminController;
  /** Payment lifecycle → Payments (Sprint 4.8; exposed via the admin transport). */
  readonly payments: PaymentsAdminController;
  /** Fulfillment/shipment lifecycle → Fulfillment (Sprint 4.9; exposed via the admin transport). */
  readonly fulfillment: FulfillmentAdminController;
  /** Carrier shipment lifecycle → Shipping (Sprint 4.10; exposed via the admin transport). */
  readonly shipping: ShippingAdminController;
  /** RMA / return lifecycle → Returns (Sprint 4.11; exposed via the admin transport). */
  readonly returns: ReturnsAdminController;
  /** Notification delivery lifecycle → Notifications (Sprint 4.12; exposed via the admin transport). */
  readonly notifications: NotificationsAdminController;
  /** Promotion rules + lifecycle → Promotions (Sprint 5.1; exposed via the admin transport). */
  readonly promotions: PromotionsAdminController;
  /** Coupon codes + redemptions → Coupons (Sprint 5.1; exposed via the admin transport). */
  readonly coupons: CouponsAdminController;
  /** Points wallet + tiers → Loyalty (Sprint 5.1; exposed via the admin transport). */
  readonly loyalty: LoyaltyAdminController;
  /** Saved products → Wishlist (Sprint 5.1; exposed via the admin transport). */
  readonly wishlist: WishlistAdminController;
  /** Product reviews → Reviews (Sprint 5.2; exposed via the admin transport). */
  readonly reviews: ReviewsAdminController;
  /** Search index config → Search (Sprint 5.2; exposed via the admin transport). */
  readonly search: SearchAdminController;
  /** Recommendation models/sets → Recommendations (Sprint 5.2; exposed via the admin transport). */
  readonly recommendations: RecommendationsAdminController;
  /** Saved reports + dashboards → Reporting (Sprint 5.3; exposed via the admin transport). */
  readonly reporting: ReportingAdminController;
  /** Feature flags → Feature Flags (Sprint 5.3; exposed via the admin transport). */
  readonly featureFlags: FeatureFlagsAdminController;
  /** A/B experiments → Experimentation (Sprint 5.3; exposed via the admin transport). */
  readonly experimentation: ExperimentationAdminController;
  /** Workflows → Automation (Sprint 5.3; exposed via the admin transport). */
  readonly automation: AutomationAdminController;
  /** Content blocks → Content (Experience Platform, Sprint 5.4; exposed via the admin transport). */
  readonly content: ContentAdminController;
  /** Locales + translations → Localization (Experience Platform, Sprint 5.4; exposed via the admin transport). */
  readonly localization: LocalizationAdminController;
  /** Media library (folders/assets/variants) → Media (Experience Platform, Sprint 5.4; exposed via the admin transport). */
  readonly mediaLibrary: MediaLibraryAdminController;
  /** SEO profiles/redirects/sitemaps → SEO (Experience Platform, Sprint 5.4; exposed via the admin transport). */
  readonly seo: SeoAdminController;
  /** Component definitions → Component Library (Experience Platform, Sprint 5.4; exposed via the admin transport). */
  readonly components: ComponentsAdminController;
  /** Themes → Theme System (Experience Platform, Sprint 5.4; exposed via the admin transport). */
  readonly theme: ThemeAdminController;
  /** Experiences (visual builder) → Experience Builder (Experience Platform, Sprint 5.4; exposed via the admin transport). */
  readonly experience: ExperienceAdminController;
  /** Pages + templates → Dynamic Pages (Experience Platform, Sprint 5.4; exposed via the admin transport). */
  readonly pages: PagesAdminController;
  /** Tenant + workspace lifecycle → Tenancy (SaaS Foundation, Sprint 5.5; exposed via the admin transport). */
  readonly tenancy: TenancyAdminController;
  /** Versioned plans, subscriptions, entitlements, billing → Licensing (SaaS Foundation, Sprint 5.5). */
  readonly licensing: LicensingAdminController;
  /** Platform-wide KPIs (Lumo-internal read-model) → Platform Console (SaaS Foundation, Sprint 5.6). */
  readonly platformConsole: PlatformConsoleAdminController;
  /** Semantic-layer metric/dimension catalog (D-064) → Analytics (read-only, Phase 9 hardening). */
  readonly analytics: AnalyticsAdminController;
  /** Discounts + Coupons screens → Pricing. */
  readonly pricing: PricingAdminController;
  /** Finance screen → Finance (ADR-0024). */
  readonly finance: FinanceAdminController;
  /** Profile/identity-timeline/journey read side → Customer-360 (Phases 6.2/6.3; read-only, Phase 8.1). */
  readonly customer360: Customer360AdminController;
  /** Feature catalog/bundle/dependency-graph read side → Feature Registry (P1.1 Control Plane; read-only, Phase 8.1). */
  readonly featureRegistry: FeatureRegistryAdminController;
  /** Platform Console read models (identity/permissions/audit/devices/incidents/trust-center/...) → Security (ADR-0023; read-only, Phase 8.1). */
  readonly security: SecurityAdminController;
  /** Drains every wired context's outbox once; returns the total number of events published. */
  readonly drainOutbox: () => Promise<number>;
  /** Integration-event types delivered so far across all wired contexts (for demonstration/tests). */
  readonly deliveredEventTypes: readonly string[];
  /**
   * The read-only framework-agnostic controllers backing the explicitly-public storefront routes
   * (Phase 9 hardening) — the SAME controllers each guarded `*AdminController` above wraps, exposed
   * here WITHOUT a guard. A public route's authorization is "this route is declared public in code"
   * (reviewed once, here), not an RBAC decision against a fabricated anonymous principal — the
   * latter would either silently over-grant under `AllowAllAccessControl` or silently 403 under Keto
   * (no policy ever grants a "public" principal anything), neither of which is what "public" means.
   * No new read logic, no new persistence — reuses `catalog`/`pricing`/`inventory`'s existing
   * `list()` use cases verbatim.
   */
  readonly publicReads: {
    readonly products: ProductController;
    readonly categories: CategoryController;
    readonly collections: CollectionController;
    readonly prices: PriceController;
    readonly inventory: InventoryController;
  };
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
  if (deps.appEnv !== "local" && (deps.accessControl === undefined || deps.auditTrail === undefined)) {
    throw new Error(
      'wireAdmin: "accessControl" and "auditTrail" must both be supplied explicitly unless ' +
        '"appEnv" is "local" (Phase 9 hardening) — a deployed environment must never silently fall ' +
        "back to AllowAllAccessControl/InMemoryAuditTrail just because a caller omitted them.",
    );
  }
  const catalog = wireCatalog(deps);
  const inventory = wireInventory(deps);
  const notifications = wireNotifications(deps);
  // Real cross-context wiring (Integration Sprint): Orders' order-received acknowledgement goes
  // through the REAL Notifications context, not an in-memory stub.
  const orders = wireOrders({
    ...deps,
    notifications: new RealOrdersNotificationPort(notifications.activities.createNotification),
  });
  const identity = wireIdentity(deps);
  const pricing = wirePricing(deps);
  const cart = wireCart(deps);
  // Promotions + Coupons + Finance are wired here (ahead of their normal position below) because
  // Checkout's real port adapters need their already-typed query surfaces.
  const promotions = wirePromotions(deps);
  const financeContext = wireFinance(deps);
  // Real cross-context wiring (Integration Sprint, Phase 1): Coupons asks the REAL Promotions
  // state, not an in-memory stub — closes the gap where even the Prisma-backed composition never
  // actually queried Promotions (see docs/PROJECT_STATE.md G-39 discussion).
  const coupons = wireCoupons({
    ...deps,
    promotions: new RealPromotionsPort(promotions.queries.checkPromotionActive),
  });
  // Real cross-context wiring (Integration Sprint, Phase 1): Checkout asks the REAL Inventory
  // availability, the REAL Pricing snapshot, the REAL Coupons+Promotions discount, and the REAL
  // Finance tax/shipping-rate calculation — not the always-valid/flat-rate in-memory stubs. All 5
  // orchestration ports are now real; none remain hardcoded to the in-memory stub.
  const checkout = wireCheckout({
    ...deps,
    inventory: new RealInventoryValidationPort(inventory.queries.checkAvailability),
    pricing: new RealPricingValidationPort(pricing.queries.validatePriceLines),
    promotion: new RealPromotionValidationPort(
      coupons.queries.lookupCouponByCode,
      promotions.queries.evaluatePromotion,
    ),
    tax: new RealTaxCalculationPort(financeContext.queries.calculateTax),
    shipping: new RealShippingCalculationPort(financeContext.queries.quoteShippingRates),
  });
  const payments = wirePayments(deps);
  const shipping = wireShipping(deps);
  // Real cross-context wiring (architecture correction, 2026-07-26): Fulfillment requests a shipment
  // through Shipping — the SINGLE owner of all carrier integration — rather than an in-memory stub
  // that pretended to talk to a carrier directly.
  const fulfillment = wireFulfillment({
    ...deps,
    shipping: new RealShippingRequestPort(shipping.activities.createShipment),
  });
  const returns = wireReturns(deps);
  const loyalty = wireLoyalty(deps);
  const wishlist = wireWishlist(deps);
  const reviews = wireReviews(deps);
  const search = wireSearch(deps);
  const recommendations = wireRecommendations(deps);
  const reporting = wireReporting(deps);
  const featureFlags = wireFeatureFlags(deps);
  const experimentation = wireExperimentation(deps);
  const automation = wireAutomation(deps);
  const content = wireContent(deps);
  const localization = wireLocalization(deps);
  const mediaLibrary = wireMediaLibrary(deps);
  const seo = wireSeo(deps);
  const components = wireComponents(deps);
  const theme = wireTheme(deps);
  const experience = wireExperience(deps);
  const pages = wirePages(deps);
  const tenancy = wireTenancy(deps);
  const licensing = wireLicensing(deps);
  const platformConsole = wirePlatformConsole();
  const analyticsContext = wireAnalytics();
  const customer360Context = wireCustomer360(deps);
  const featureRegistryContext = wireFeatureRegistry(deps);
  const securityContext = wireSecurity(deps);
  const accessControl = deps.accessControl ?? new AllowAllAccessControl();
  const auditTrail = deps.auditTrail ?? new InMemoryAuditTrail();
  const guard = new AdminGuard({ accessControl, auditTrail, clock: deps.clock });

  const contexts: readonly DrainableContext[] = [
    catalog,
    inventory,
    orders,
    identity,
    pricing,
    cart,
    checkout,
    payments,
    fulfillment,
    shipping,
    returns,
    notifications,
    promotions,
    coupons,
    loyalty,
    wishlist,
    reviews,
    search,
    recommendations,
    reporting,
    featureFlags,
    experimentation,
    automation,
    content,
    localization,
    mediaLibrary,
    seo,
    components,
    theme,
    experience,
    pages,
    tenancy,
    licensing,
    financeContext,
    featureRegistryContext,
    securityContext,
  ];

  return {
    products: new ProductsAdminController({
      products: catalog.products,
      brands: catalog.brands,
      categories: catalog.categories,
      collections: catalog.collections,
      guard,
    }),
    inventory: new InventoryAdminController({
      inventory: inventory.inventory,
      warehouses: inventory.warehouses,
      guard,
    }),
    orders: new OrdersAdminController({ orders: orders.orders, guard }),
    customers: new CustomersAdminController({ customers: identity.customers, guard }),
    access: new AccessAdminController({ access: identity.access, guard }),
    cart: new CartAdminController({ cart: cart.cart, guard }),
    checkout: new CheckoutAdminController({ checkout: checkout.checkout, guard }),
    payments: new PaymentsAdminController({ payments: payments.payments, guard }),
    fulfillment: new FulfillmentAdminController({ fulfillment: fulfillment.fulfillment, guard }),
    shipping: new ShippingAdminController({ shipping: shipping.shipping, guard }),
    returns: new ReturnsAdminController({ returns: returns.returns, guard }),
    notifications: new NotificationsAdminController({ notifications: notifications.notifications, guard }),
    promotions: new PromotionsAdminController({ promotions: promotions.promotions, guard }),
    coupons: new CouponsAdminController({ coupons: coupons.coupons, guard }),
    loyalty: new LoyaltyAdminController({ loyalty: loyalty.loyalty, guard }),
    wishlist: new WishlistAdminController({ wishlist: wishlist.wishlist, guard }),
    reviews: new ReviewsAdminController({ reviews: reviews.reviews, guard }),
    search: new SearchAdminController({ search: search.search, guard }),
    recommendations: new RecommendationsAdminController({ recommendations: recommendations.recommendations, guard }),
    reporting: new ReportingAdminController({ reporting: reporting.reporting, guard }),
    featureFlags: new FeatureFlagsAdminController({ featureFlags: featureFlags.featureFlags, guard }),
    experimentation: new ExperimentationAdminController({ experimentation: experimentation.experimentation, guard }),
    automation: new AutomationAdminController({ automation: automation.automation, guard }),
    content: new ContentAdminController({ content: content.content, guard }),
    localization: new LocalizationAdminController({ localization: localization.localization, guard }),
    mediaLibrary: new MediaLibraryAdminController({ library: mediaLibrary.library, guard }),
    seo: new SeoAdminController({ seo: seo.seo, guard }),
    components: new ComponentsAdminController({ components: components.components, guard }),
    theme: new ThemeAdminController({ theme: theme.theme, guard }),
    experience: new ExperienceAdminController({ experience: experience.experience, guard }),
    pages: new PagesAdminController({ pages: pages.pages, guard }),
    tenancy: new TenancyAdminController({ tenancy: tenancy.tenancy, guard }),
    licensing: new LicensingAdminController({ licensing: licensing.licensing, guard }),
    platformConsole: new PlatformConsoleAdminController({ console: platformConsole.console, guard }),
    analytics: new AnalyticsAdminController({ analytics: analyticsContext.console, guard }),
    pricing: new PricingAdminController({
      prices: pricing.prices,
      priceLists: pricing.priceLists,
      registry: pricing.registry,
      guard,
    }),
    finance: new FinanceAdminController({ finance: financeContext.finance, guard }),
    customer360: new Customer360AdminController({
      customer360: customer360Context.customer360,
      guard,
    }),
    featureRegistry: new FeatureRegistryAdminController({
      featureRegistry: featureRegistryContext.featureRegistry,
      guard,
    }),
    security: new SecurityAdminController({
      security: securityContext.security,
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
    publicReads: {
      products: catalog.products,
      categories: catalog.categories,
      collections: catalog.collections,
      prices: pricing.prices,
      inventory: inventory.inventory,
    },
  };
}
