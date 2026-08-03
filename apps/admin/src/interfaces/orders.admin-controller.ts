import type { Principal } from "@platform/contracts";
import type { OrderController } from "@platform/orders";
import type { AdminGuard } from "./admin-guard";
import type { AdminResponse } from "./admin-response";

export interface OrdersAdminControllerDeps {
  readonly orders: OrderController;
  readonly guard: AdminGuard;
}

/**
 * Wires the **Orders** admin screen to the Orders context — the legacy place/markPaid/refund path plus the
 * full checkout-driven lifecycle (Sprint 4.7): create-from-checkout, generic validated transitions, and the
 * payment/fulfillment requests (via Orders' outbound ports). Pure delegation; every action authorizes the
 * acting principal first (RBAC seam, ADR-0007). Orders owns the lifecycle only — no capture/reserve/pricing.
 */
export class OrdersAdminController {
  private readonly orders: OrderController;
  private readonly guard: AdminGuard;

  constructor(deps: OrdersAdminControllerDeps) {
    this.orders = deps.orders;
    this.guard = deps.guard;
  }

  async createFromCheckout(
    principal: Principal,
    input: Parameters<OrderController["createFromCheckout"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "orders:create");
    if (denied) return denied;
    return this.orders.createFromCheckout(input);
  }

  async advanceOrder(
    principal: Principal,
    input: Parameters<OrderController["advance"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "orders:transition");
    if (denied) return denied;
    return this.orders.advance(input);
  }

  async requestPayment(
    principal: Principal,
    input: Parameters<OrderController["requestPayment"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "orders:request_payment");
    if (denied) return denied;
    return this.orders.requestPayment(input);
  }

  async requestFulfillment(
    principal: Principal,
    input: Parameters<OrderController["requestFulfillment"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "orders:request_fulfillment");
    if (denied) return denied;
    return this.orders.requestFulfillment(input);
  }

  async placeOrder(
    principal: Principal,
    input: Parameters<OrderController["place"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "orders:place");
    if (denied) return denied;
    return this.orders.place(input);
  }

  async markOrderPaid(
    principal: Principal,
    input: Parameters<OrderController["markPaid"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "orders:mark_paid");
    if (denied) return denied;
    return this.orders.markPaid(input);
  }

  async refundOrder(
    principal: Principal,
    input: Parameters<OrderController["refund"]>[0],
  ): Promise<AdminResponse> {
    const denied = await this.guard.ensure(principal, "orders:refund");
    if (denied) return denied;
    return this.orders.refund(input);
  }
}
