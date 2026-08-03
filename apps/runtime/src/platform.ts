import { PlatformRuntime } from "./module";
import { cartModule } from "./modules/cart.module";
import { catalogModule } from "./modules/catalog.module";
import { automationModule } from "./modules/automation.module";
import { checkoutModule } from "./modules/checkout.module";
import { componentsModule } from "./modules/components.module";
import { contentModule } from "./modules/content.module";
import { couponsModule } from "./modules/coupons.module";
import { customer360Module } from "./modules/customer-360.module";
import { experienceModule } from "./modules/experience.module";
import { entitlementModule } from "./modules/entitlement.module";
import { experimentationModule } from "./modules/experimentation.module";
import { featureFlagsModule } from "./modules/feature-flags.module";
import { featureRegistryModule } from "./modules/feature-registry.module";
import { financeModule } from "./modules/finance.module";
import { analyticsModule } from "./modules/analytics.module";
import { fulfillmentModule } from "./modules/fulfillment.module";
import { identityModule } from "./modules/identity.module";
import { inventoryModule } from "./modules/inventory.module";
import { licensingModule } from "./modules/licensing.module";
import { localizationModule } from "./modules/localization.module";
import { loyaltyModule } from "./modules/loyalty.module";
import { mediaModule } from "./modules/media.module";
import { notificationsModule } from "./modules/notifications.module";
import { pagesModule } from "./modules/pages.module";
import { platformConsoleModule } from "./modules/platform-console.module";
import { reportingModule } from "./modules/reporting.module";
import { seoModule } from "./modules/seo.module";
import { tenancyModule } from "./modules/tenancy.module";
import { themeModule } from "./modules/theme.module";
import { trackingModule } from "./modules/tracking.module";
import { ordersModule } from "./modules/orders.module";
import { paymentsModule } from "./modules/payments.module";
import { pricingModule } from "./modules/pricing.module";
import { promotionsModule } from "./modules/promotions.module";
import { recommendationsModule } from "./modules/recommendations.module";
import { returnsModule } from "./modules/returns.module";
import { reviewsModule } from "./modules/reviews.module";
import { searchModule } from "./modules/search.module";
import { securityModule } from "./modules/security.module";
import { shippingModule } from "./modules/shipping.module";
import { wishlistModule } from "./modules/wishlist.module";

/**
 * Assembles the platform's runtime modules (Phase 4). Adding a bounded context to the runtime lifecycle
 * is one line here — no other change. The {@link PlatformRuntime} verifies every module (fail-closed)
 * before starting any, so a mis-configured or contract-violating context stops the boot.
 */
export function createPlatformRuntime(): PlatformRuntime {
  return new PlatformRuntime()
    .register(identityModule())
    .register(catalogModule())
    .register(inventoryModule())
    .register(pricingModule())
    .register(cartModule())
    .register(checkoutModule())
    .register(ordersModule())
    .register(paymentsModule())
    .register(fulfillmentModule())
    .register(shippingModule())
    .register(returnsModule())
    .register(notificationsModule())
    .register(promotionsModule())
    .register(couponsModule())
    .register(loyaltyModule())
    .register(wishlistModule())
    .register(reviewsModule())
    .register(searchModule())
    .register(recommendationsModule())
    .register(reportingModule())
    .register(featureFlagsModule())
    .register(experimentationModule())
    .register(automationModule())
    .register(contentModule())
    .register(localizationModule())
    .register(mediaModule())
    .register(seoModule())
    .register(componentsModule())
    .register(themeModule())
    .register(experienceModule())
    .register(pagesModule())
    .register(tenancyModule())
    .register(licensingModule())
    .register(featureRegistryModule())
    .register(entitlementModule())
    .register(platformConsoleModule())
    .register(financeModule())
    .register(analyticsModule())
    .register(securityModule())
    .register(trackingModule())
    .register(customer360Module());
}
