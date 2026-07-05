import type { CapturePayment, CapturePaymentInput } from "../application/capture-payment.use-case";
import type {
  CreatePaymentIntent,
  CreatePaymentIntentInput,
} from "../application/create-payment-intent.use-case";
import type { FailPayment, FailPaymentInput } from "../application/fail-payment.use-case";
import type { RefundPayment, RefundPaymentInput } from "../application/refund-payment.use-case";
import { type ControllerResponse, present } from "./presenter";

export interface PaymentControllerDeps {
  readonly createPaymentIntent: CreatePaymentIntent;
  readonly capturePayment: CapturePayment;
  readonly failPayment: FailPayment;
  readonly refundPayment: RefundPayment;
}

/** Framework-agnostic interface boundary for payment use-cases (no HTTP server). */
export class PaymentController {
  private readonly deps: PaymentControllerDeps;

  constructor(deps: PaymentControllerDeps) {
    this.deps = deps;
  }

  async createIntent(input: CreatePaymentIntentInput): Promise<ControllerResponse> {
    return present(await this.deps.createPaymentIntent.execute(input), 201);
  }

  async capture(input: CapturePaymentInput): Promise<ControllerResponse> {
    return present(await this.deps.capturePayment.execute(input), 200);
  }

  async fail(input: FailPaymentInput): Promise<ControllerResponse> {
    return present(await this.deps.failPayment.execute(input), 200);
  }

  async refund(input: RefundPaymentInput): Promise<ControllerResponse> {
    return present(await this.deps.refundPayment.execute(input), 200);
  }
}
