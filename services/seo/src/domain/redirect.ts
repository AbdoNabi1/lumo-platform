import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import { SeoChanged, type SeoEventName } from "./events/seo-changed.event";
import { redirectStatusCode, type RedirectKind } from "./value-objects/seo";

export type RedirectStatus = "active" | "disabled";

interface RedirectProps {
  readonly fromPath: string;
  toPath: string;
  kind: RedirectKind;
  status: RedirectStatus;
}

/** A redirect rule (`fromPath` → `toPath`, 301/302). Owned by SEO. */
export class Redirect extends AggregateRoot<RedirectProps> {
  static create(id: UniqueEntityId, fromPath: string, toPath: string, kind: RedirectKind, eventId: string, occurredAt: Date): Redirect {
    const from = fromPath.trim();
    const to = toPath.trim();
    if (from.length === 0 || to.length === 0) throw new BusinessRuleError("A redirect needs a from and to path");
    if (from === to) throw new BusinessRuleError("A redirect cannot point to itself");
    const redirect = new Redirect({ fromPath: from, toPath: to, kind, status: "active" }, id);
    redirect.emit("seo.redirect.created", eventId, occurredAt);
    return redirect;
  }

  static reconstitute(id: UniqueEntityId, base: { readonly fromPath: string; readonly toPath: string; readonly kind: RedirectKind; readonly status: RedirectStatus; readonly version: number }): Redirect {
    return new Redirect({ fromPath: base.fromPath, toPath: base.toPath, kind: base.kind, status: base.status }, id, base.version);
  }

  retarget(toPath: string, kind: RedirectKind, eventId: string, occurredAt: Date): void {
    const to = toPath.trim();
    if (to.length === 0) throw new BusinessRuleError("A redirect needs a to path");
    if (to === this.props.fromPath) throw new BusinessRuleError("A redirect cannot point to itself");
    this.props.toPath = to;
    this.props.kind = kind;
    this.emit("seo.redirect.updated", eventId, occurredAt);
  }

  disable(eventId: string, occurredAt: Date): void {
    if (this.props.status === "disabled") throw new BusinessRuleError("Redirect is already disabled");
    this.props.status = "disabled";
    this.emit("seo.redirect.disabled", eventId, occurredAt);
  }

  enable(eventId: string, occurredAt: Date): void {
    this.props.status = "active";
    this.emit("seo.redirect.updated", eventId, occurredAt);
  }

  get fromPath(): string { return this.props.fromPath; }
  get toPath(): string { return this.props.toPath; }
  get kind(): RedirectKind { return this.props.kind; }
  get statusCode(): 301 | 302 { return redirectStatusCode(this.props.kind); }
  get status(): RedirectStatus { return this.props.status; }

  private emit(event: SeoEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(new SeoChanged({ eventId, aggregateId: this.id, occurredAt }, { aggregateId: this.id.toString(), aggregate: "redirect", key: this.props.fromPath, event, status: this.props.status }));
  }
}
