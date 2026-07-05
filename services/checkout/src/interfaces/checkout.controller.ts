import type {
  CompleteCheckout,
  CompleteCheckoutInput,
} from "../application/complete-checkout.use-case";
import type { FailCheckout, FailCheckoutInput } from "../application/fail-checkout.use-case";
import type { StartCheckout, StartCheckoutInput } from "../application/start-checkout.use-case";
import { type ControllerResponse, present } from "./presenter";

export interface CheckoutControllerDeps {
  readonly startCheckout: StartCheckout;
  readonly completeCheckout: CompleteCheckout;
  readonly failCheckout: FailCheckout;
}

/** Framework-agnostic interface boundary for checkout use-cases (no HTTP server). */
export class CheckoutController {
  private readonly deps: CheckoutControllerDeps;

  constructor(deps: CheckoutControllerDeps) {
    this.deps = deps;
  }

  async start(input: StartCheckoutInput): Promise<ControllerResponse> {
    return present(await this.deps.startCheckout.execute(input), 201);
  }

  async complete(input: CompleteCheckoutInput): Promise<ControllerResponse> {
    return present(await this.deps.completeCheckout.execute(input), 200);
  }

  async fail(input: FailCheckoutInput): Promise<ControllerResponse> {
    return present(await this.deps.failCheckout.execute(input), 200);
  }
}
