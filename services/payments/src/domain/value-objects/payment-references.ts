import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

interface PspReferenceProps {
  /** PSP name (e.g. `stripe`, `adyen`) — provider choice is composition/config, never in the domain. */
  readonly provider: string;
  /** The provider's own intent/charge id. Card data never transits the platform (G-27). */
  readonly providerIntentId: string;
}

/** A provider-agnostic reference to the PSP's intent — the link between our intent and the provider's. */
export class PspReference extends ValueObject<PspReferenceProps> {
  static create(provider: string, providerIntentId: string): Result<PspReference, ValidationError> {
    const issues: { readonly field: string; readonly message: string }[] = [];
    if (provider.trim().length === 0) issues.push({ field: "provider", message: "required" });
    if (providerIntentId.trim().length === 0)
      issues.push({ field: "providerIntentId", message: "required" });
    if (issues.length > 0) return err(new ValidationError("Invalid PSP reference", issues));
    return ok(new PspReference({ provider, providerIntentId }));
  }

  static from(props: PspReferenceProps): PspReference {
    return new PspReference(props);
  }

  get provider(): string {
    return this.props.provider;
  }
  get providerIntentId(): string {
    return this.props.providerIntentId;
  }
}

interface PaymentMethodProps {
  /** Method type (e.g. `card`, `wallet`, `bank`). */
  readonly type: string;
  /** Tokenized method reference from the PSP (never raw card data, G-27). */
  readonly token: string;
}

/** The chosen payment method — a type + a PSP token reference. Raw card data is never stored. */
export class PaymentMethod extends ValueObject<PaymentMethodProps> {
  static create(type: string, token: string): Result<PaymentMethod, ValidationError> {
    const issues: { readonly field: string; readonly message: string }[] = [];
    if (type.trim().length === 0) issues.push({ field: "type", message: "required" });
    if (token.trim().length === 0) issues.push({ field: "token", message: "required" });
    if (issues.length > 0) return err(new ValidationError("Invalid payment method", issues));
    return ok(new PaymentMethod({ type, token }));
  }

  static from(props: PaymentMethodProps): PaymentMethod {
    return new PaymentMethod(props);
  }

  get type(): string {
    return this.props.type;
  }
  get token(): string {
    return this.props.token;
  }
}
