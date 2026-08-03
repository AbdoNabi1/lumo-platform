import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";

/** How a workflow is triggered — by an integration event or on a schedule. */
export type TriggerKind = "event" | "schedule";

interface AutomationTriggerProps {
  readonly kind: TriggerKind;
  /** The integration event type that fires an `event` trigger (e.g. `orders.order.paid`). */
  readonly eventType?: string;
  /** The cron expression for a `schedule` trigger. */
  readonly cron?: string;
}

/** What starts a workflow — an event subscription or a cron schedule. */
export class AutomationTrigger extends ValueObject<AutomationTriggerProps> {
  static create(kind: TriggerKind, extras: { readonly eventType?: string; readonly cron?: string } = {}): Result<AutomationTrigger, ValidationError> {
    if (kind === "event" && (extras.eventType === undefined || extras.eventType.trim().length === 0)) {
      return err(new ValidationError("Invalid trigger", [{ field: "eventType", message: "required for an event trigger" }]));
    }
    if (kind === "schedule" && (extras.cron === undefined || extras.cron.trim().length === 0)) {
      return err(new ValidationError("Invalid trigger", [{ field: "cron", message: "required for a schedule trigger" }]));
    }
    return ok(new AutomationTrigger({ kind, ...(extras.eventType !== undefined ? { eventType: extras.eventType } : {}), ...(extras.cron !== undefined ? { cron: extras.cron } : {}) }));
  }

  static from(props: AutomationTriggerProps): AutomationTrigger {
    return new AutomationTrigger(props);
  }

  get kind(): TriggerKind { return this.props.kind; }
  get eventType(): string | undefined { return this.props.eventType; }
  get cron(): string | undefined { return this.props.cron; }
}

/** What an action does — orchestration only (never owns business entities). */
export type ActionKind = "emit_event" | "call_port" | "notify";

interface AutomationActionProps {
  readonly kind: ActionKind;
  /** The target of the action (an event type / a port key / a notification template) — a reference. */
  readonly target: string;
  /** Static configuration for the action (JSON-serialisable) — no PII. */
  readonly config: Readonly<Record<string, string>>;
}

/** A step in a workflow — dispatched through the outbound action-dispatcher port (never a direct business call). */
export class AutomationAction extends ValueObject<AutomationActionProps> {
  static create(kind: ActionKind, target: string, config: Readonly<Record<string, string>> = {}): Result<AutomationAction, ValidationError> {
    if (target.trim().length === 0) return err(new ValidationError("Invalid action", [{ field: "target", message: "required" }]));
    return ok(new AutomationAction({ kind, target, config: { ...config } }));
  }

  static from(props: AutomationActionProps): AutomationAction {
    return new AutomationAction({ ...props, config: { ...props.config } });
  }

  get kind(): ActionKind { return this.props.kind; }
  get target(): string { return this.props.target; }
  get config(): Readonly<Record<string, string>> { return this.props.config; }
}
