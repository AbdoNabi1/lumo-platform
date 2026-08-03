import type { Principal } from "@platform/contracts";
import type { PriceController, PriceListController, RegistryController } from "@platform/pricing";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface PricingAdminControllerDeps {
  readonly prices: PriceController;
  readonly priceLists: PriceListController;
  readonly registry: RegistryController;
  readonly guard: AdminGuard;
}

/**
 * Wires the admin **Pricing** screens to the Pricing context — price lists, prices (base/compare-at/cost,
 * effective window, publication) plus tax-class classifications and pricing rules (list-price adjustments;
 * Sprint 4.4). Pure delegation; every action authorizes the acting principal first (RBAC seam, ADR-0007).
 * Checkout-time promotions/coupons are NOT here — that is a Checkout/Promotions concern.
 */
export class PricingAdminController {
  private readonly prices: PriceController;
  private readonly priceLists: PriceListController;
  private readonly registry: RegistryController;
  private readonly guard: AdminGuard;

  constructor(deps: PricingAdminControllerDeps) {
    this.prices = deps.prices;
    this.priceLists = deps.priceLists;
    this.registry = deps.registry;
    this.guard = deps.guard;
  }

  async createPriceList(
    principal: Principal,
    input: Parameters<PriceListController["create"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "pricing:create_price_list");
    if (denied) return denied;
    return this.priceLists.create(input);
  }

  async activatePriceList(
    principal: Principal,
    input: Parameters<PriceListController["activate"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "pricing:activate_price_list");
    if (denied) return denied;
    return this.priceLists.activate(input);
  }

  async createPrice(
    principal: Principal,
    input: Parameters<PriceController["create"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "pricing:create_price");
    if (denied) return denied;
    return this.prices.create(input);
  }

  async changePrice(
    principal: Principal,
    input: Parameters<PriceController["change"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "pricing:change_price");
    if (denied) return denied;
    return this.prices.change(input);
  }

  async publishPrice(
    principal: Principal,
    input: Parameters<PriceController["publish"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "pricing:publish_price");
    if (denied) return denied;
    return this.prices.publish(input);
  }

  async listPrices(
    principal: Principal,
    input: Parameters<PriceController["list"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "pricing:read");
    if (denied) return denied;
    return this.prices.list(input);
  }

  async createTaxClass(
    principal: Principal,
    input: Parameters<RegistryController["createTaxClass"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "pricing:create_tax_class");
    if (denied) return denied;
    return this.registry.createTaxClass(input);
  }

  async createPricingRule(
    principal: Principal,
    input: Parameters<RegistryController["createPricingRule"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "pricing:create_rule");
    if (denied) return denied;
    return this.registry.createPricingRule(input);
  }
}
