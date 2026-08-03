import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

/** The delivery channels Notifications routes through. `in_app` is delivered internally (no external provider). */
export type NotificationChannelValue = "email" | "sms" | "push" | "webhook" | "in_app";

const VALUES: ReadonlySet<string> = new Set<NotificationChannelValue>([
  "email",
  "sms",
  "push",
  "webhook",
  "in_app",
]);

interface NotificationChannelProps {
  readonly value: NotificationChannelValue;
}

/** A delivery channel. The channel selects which outbound provider port a send is routed to (never the domain). */
export class NotificationChannel extends ValueObject<NotificationChannelProps> {
  static create(value: string): Result<NotificationChannel, ValidationError> {
    if (!VALUES.has(value)) {
      return err(
        new ValidationError("Invalid channel", [
          { field: "channel", message: `must be one of ${[...VALUES].join(", ")}` },
        ]),
      );
    }
    return ok(new NotificationChannel({ value: value as NotificationChannelValue }));
  }

  static from(value: NotificationChannelValue): NotificationChannel {
    return new NotificationChannel({ value });
  }

  /** `in_app` is delivered by persisting for the app to read — it has no external provider port. */
  get isExternal(): boolean {
    return this.props.value !== "in_app";
  }

  get value(): NotificationChannelValue {
    return this.props.value;
  }
}
