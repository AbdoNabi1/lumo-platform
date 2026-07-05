import type { MarkOrderPaid, MarkOrderPaidInput } from "../application/mark-order-paid.use-case";
import type { PlaceOrder, PlaceOrderInput } from "../application/place-order.use-case";
import type { RefundOrder, RefundOrderInput } from "../application/refund-order.use-case";
import { type ControllerResponse, present } from "./presenter";

export interface OrderControllerDeps {
  readonly placeOrder: PlaceOrder;
  readonly markOrderPaid: MarkOrderPaid;
  readonly refundOrder: RefundOrder;
}

/** Framework-agnostic interface boundary for order use-cases (no HTTP server). */
export class OrderController {
  private readonly deps: OrderControllerDeps;

  constructor(deps: OrderControllerDeps) {
    this.deps = deps;
  }

  async place(input: PlaceOrderInput): Promise<ControllerResponse> {
    return present(await this.deps.placeOrder.execute(input), 201);
  }

  async markPaid(input: MarkOrderPaidInput): Promise<ControllerResponse> {
    return present(await this.deps.markOrderPaid.execute(input), 200);
  }

  async refund(input: RefundOrderInput): Promise<ControllerResponse> {
    return present(await this.deps.refundOrder.execute(input), 200);
  }
}
