import { AggregateRoot, BusinessRuleError, type UniqueEntityId } from "@platform/domain";
import { LocalizationTransitioned, type LocalizationEventName } from "./events/localization-transitioned.event";
import { type LocaleCode } from "./value-objects/locale-code";

export type TextDirection = "ltr" | "rtl";
export type LocaleStatus = "active" | "disabled";

interface LocaleProps {
  readonly code: LocaleCode;
  name: string;
  direction: TextDirection;
  status: LocaleStatus;
  isDefault: boolean;
}

/** A locale in the tenant's locale registry (`en-US`, `ar-SA`, …). Localization owns the canonical locale set. */
export class Locale extends AggregateRoot<LocaleProps> {
  static create(id: UniqueEntityId, code: LocaleCode, name: string, direction: TextDirection, eventId: string, occurredAt: Date): Locale {
    if (name.trim().length === 0) throw new BusinessRuleError("A locale needs a name");
    const locale = new Locale({ code, name: name.trim(), direction, status: "active", isDefault: false }, id);
    locale.emit("localization.locale.registered", eventId, occurredAt);
    return locale;
  }

  static reconstitute(id: UniqueEntityId, base: { readonly code: LocaleCode; readonly name: string; readonly direction: TextDirection; readonly status: LocaleStatus; readonly isDefault: boolean; readonly version: number }): Locale {
    return new Locale({ code: base.code, name: base.name, direction: base.direction, status: base.status, isDefault: base.isDefault }, id, base.version);
  }

  enable(eventId: string, occurredAt: Date): void {
    if (this.props.status === "active") throw new BusinessRuleError("Locale is already active");
    this.props.status = "active";
    this.emit("localization.locale.enabled", eventId, occurredAt);
  }

  disable(eventId: string, occurredAt: Date): void {
    if (this.props.isDefault) throw new BusinessRuleError("The default locale cannot be disabled");
    if (this.props.status === "disabled") throw new BusinessRuleError("Locale is already disabled");
    this.props.status = "disabled";
    this.emit("localization.locale.disabled", eventId, occurredAt);
  }

  makeDefault(eventId: string, occurredAt: Date): void {
    if (this.props.status !== "active") throw new BusinessRuleError("Only an active locale can be the default");
    this.props.isDefault = true;
    this.emit("localization.locale.made_default", eventId, occurredAt);
  }

  get code(): LocaleCode { return this.props.code; }
  get name(): string { return this.props.name; }
  get direction(): TextDirection { return this.props.direction; }
  get status(): LocaleStatus { return this.props.status; }
  get isDefault(): boolean { return this.props.isDefault; }

  private emit(event: LocalizationEventName, eventId: string, occurredAt: Date): void {
    this.addDomainEvent(new LocalizationTransitioned({ eventId, aggregateId: this.id, occurredAt }, { aggregateId: this.id.toString(), aggregate: "locale", key: this.props.code.value, event, status: this.props.status }));
  }
}
