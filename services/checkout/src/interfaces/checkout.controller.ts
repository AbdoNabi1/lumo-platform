import type {
  SelectPayment,
  SelectPaymentInput,
  SelectShipping,
  SelectShippingInput,
  SetAddressInput,
  SetBillingAddress,
  SetShippingAddress,
} from "../application/checkout-details.use-cases";
import type {
  ExpireCheckout,
  GenerateOrderDraft,
  GeneratePaymentIntentRequest,
  LockCheckout,
} from "../application/checkout-handoff.use-cases";
import type {
  RecalculateTotals,
  RequestShippingQuote,
  RequestTaxCalculation,
  ValidateCheckout,
  ValidatePromotion,
  ValidatePromotionInput,
} from "../application/checkout-orchestration.use-cases";
import type {
  CompleteCheckout,
  CompleteCheckoutInput,
} from "../application/complete-checkout.use-case";
import type { FailCheckout, FailCheckoutInput } from "../application/fail-checkout.use-case";
import type { StartCheckout, StartCheckoutInput } from "../application/start-checkout.use-case";
import { type ControllerResponse, present } from "./presenter";

export interface CheckoutControllerDeps {
  readonly startCheckout: StartCheckout;
  readonly setBillingAddress: SetBillingAddress;
  readonly setShippingAddress: SetShippingAddress;
  readonly selectShipping: SelectShipping;
  readonly selectPayment: SelectPayment;
  readonly requestTaxCalculation: RequestTaxCalculation;
  readonly requestShippingQuote: RequestShippingQuote;
  readonly validateCheckout: ValidateCheckout;
  readonly validatePromotion: ValidatePromotion;
  readonly recalculateTotals: RecalculateTotals;
  readonly lockCheckout: LockCheckout;
  readonly expireCheckout: ExpireCheckout;
  readonly generateOrderDraft: GenerateOrderDraft;
  readonly generatePaymentIntentRequest: GeneratePaymentIntentRequest;
  readonly completeCheckout: CompleteCheckout;
  readonly failCheckout: FailCheckout;
}

type Ref = { readonly checkoutSessionId: string };

/** Framework-agnostic interface boundary for checkout orchestration use-cases (no HTTP server). */
export class CheckoutController {
  private readonly deps: CheckoutControllerDeps;

  constructor(deps: CheckoutControllerDeps) {
    this.deps = deps;
  }

  async start(input: StartCheckoutInput): Promise<ControllerResponse> {
    return present(await this.deps.startCheckout.execute(input), 201);
  }
  async setBilling(input: SetAddressInput): Promise<ControllerResponse> {
    return present(await this.deps.setBillingAddress.execute(input), 200);
  }
  async setShipping(input: SetAddressInput): Promise<ControllerResponse> {
    return present(await this.deps.setShippingAddress.execute(input), 200);
  }
  async selectShippingMethod(input: SelectShippingInput): Promise<ControllerResponse> {
    return present(await this.deps.selectShipping.execute(input), 200);
  }
  async selectPaymentMethod(input: SelectPaymentInput): Promise<ControllerResponse> {
    return present(await this.deps.selectPayment.execute(input), 200);
  }
  async requestTax(input: Ref): Promise<ControllerResponse> {
    return present(await this.deps.requestTaxCalculation.execute(input), 200);
  }
  async requestShipping(input: Ref): Promise<ControllerResponse> {
    return present(await this.deps.requestShippingQuote.execute(input), 200);
  }
  async validate(input: Ref): Promise<ControllerResponse> {
    return present(await this.deps.validateCheckout.execute(input), 200);
  }
  async validatePromo(input: ValidatePromotionInput): Promise<ControllerResponse> {
    return present(await this.deps.validatePromotion.execute(input), 200);
  }
  async recalculate(input: Ref): Promise<ControllerResponse> {
    return present(await this.deps.recalculateTotals.execute(input), 200);
  }
  async lock(input: Ref): Promise<ControllerResponse> {
    return present(await this.deps.lockCheckout.execute(input), 200);
  }
  async expire(input: Ref): Promise<ControllerResponse> {
    return present(await this.deps.expireCheckout.execute(input), 200);
  }
  async orderDraft(input: Ref): Promise<ControllerResponse> {
    return present(await this.deps.generateOrderDraft.execute(input), 200);
  }
  async paymentIntentRequest(input: Ref): Promise<ControllerResponse> {
    return present(await this.deps.generatePaymentIntentRequest.execute(input), 200);
  }
  async complete(input: CompleteCheckoutInput): Promise<ControllerResponse> {
    return present(await this.deps.completeCheckout.execute(input), 200);
  }
  async fail(input: FailCheckoutInput): Promise<ControllerResponse> {
    return present(await this.deps.failCheckout.execute(input), 200);
  }
}
