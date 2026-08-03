import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import { PagesTransitioned, type PagesEventName } from "./events/pages-transitioned.event";
import type { PageKind } from "./page";

export type TemplateStatus = "draft" | "published";

interface TemplateProps {
  readonly key: string;
  name: string;
  readonly kind: PageKind;
  /** The base Experience (layout) a page created from this template starts from, by ref. */
  experienceRef: string | null;
  status: TemplateStatus;
}

/** A reusable page template — a named, publishable starting point (kind + base experience ref) for new pages. */
export class Template extends AggregateRoot<TemplateProps> {
  static create(id: UniqueEntityId, input: { readonly key: string; readonly name: string; readonly kind: PageKind; readonly experienceRef?: string | null }, eventId: string, occurredAt: Date): Template {
    if (input.key.trim().length === 0) throw new BusinessRuleError("A template needs a key");
    if (input.name.trim().length === 0) throw new BusinessRuleError("A template needs a name");
    const template = new Template({ key: input.key.trim(), name: input.name.trim(), kind: input.kind, experienceRef: input.experienceRef?.trim() ?? null, status: "draft" }, id);
    template.emit("pages.template.created", eventId, occurredAt);
    return template;
  }

  static reconstitute(id: UniqueEntityId, base: { readonly key: string; readonly name: string; readonly kind: PageKind; readonly experienceRef: string | null; readonly status: TemplateStatus; readonly version: number }): Template {
    return new Template({ key: base.key, name: base.name, kind: base.kind, experienceRef: base.experienceRef, status: base.status }, id, base.version);
  }

  publish(eventId: string, occurredAt: Date): void {
    if (this.props.status === "published") return; // idempotent
    if (this.props.experienceRef === null) throw new BusinessRuleError("A template needs a base experience before publishing");
    this.props.status = "published";
    this.emit("pages.template.published", eventId, occurredAt);
  }

  get key(): string { return this.props.key; }
  get name(): string { return this.props.name; }
  get kind(): PageKind { return this.props.kind; }
  get experienceRef(): string | null { return this.props.experienceRef; }
  get status(): TemplateStatus { return this.props.status; }

  private emit(event: PagesEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(new PagesTransitioned({ eventId, aggregateId: this.id, occurredAt }, { aggregateId: this.id.toString(), aggregate: "template", key: this.props.key, event, status: this.props.status }));
  }
}
