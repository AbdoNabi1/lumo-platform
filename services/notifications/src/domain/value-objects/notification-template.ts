import { ValidationError, ValueObject } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";
import { RenderedContent } from "./rendered-content";

interface NotificationTemplateProps {
  /** The template's key (into a template registry owned elsewhere — Notifications only renders it). */
  readonly templateKey: string;
  readonly locale: string;
  /** Optional subject template (channels like email) — `{{var}}` placeholders. */
  readonly subjectTemplate?: string;
  /** Body template with `{{var}}` placeholders. */
  readonly bodyTemplate: string;
}

/** Replaces every `{{ key }}` placeholder with the matching variable; unknown placeholders resolve to "". */
function substitute(template: string, variables: Readonly<Record<string, string>>): string {
  return template.replace(
    /\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g,
    (_match, key: string) => variables[key] ?? "",
  );
}

/**
 * A notification template + the rendering rule. Template *authoring* lives elsewhere (Marketing/CRM);
 * Notifications owns only **rendering** — deterministic variable substitution into the subject/body. Rendering
 * is pure and side-effect-free (no provider calls).
 */
export class NotificationTemplate extends ValueObject<NotificationTemplateProps> {
  static create(
    templateKey: string,
    bodyTemplate: string,
    extras: { readonly locale?: string; readonly subjectTemplate?: string } = {},
  ): Result<NotificationTemplate, ValidationError> {
    const issues: { readonly field: string; readonly message: string }[] = [];
    if (templateKey.trim().length === 0) issues.push({ field: "templateKey", message: "required" });
    if (bodyTemplate.length === 0) issues.push({ field: "bodyTemplate", message: "required" });
    if (issues.length > 0) return err(new ValidationError("Invalid template", issues));
    return ok(
      new NotificationTemplate({
        templateKey: templateKey.trim(),
        bodyTemplate,
        locale: extras.locale ?? "en",
        ...(extras.subjectTemplate !== undefined
          ? { subjectTemplate: extras.subjectTemplate }
          : {}),
      }),
    );
  }

  static from(props: NotificationTemplateProps): NotificationTemplate {
    return new NotificationTemplate(props);
  }

  /** Renders the template with `variables` into the message body (+ subject when present). Pure. */
  render(variables: Readonly<Record<string, string>>): RenderedContent {
    const body = substitute(this.props.bodyTemplate, variables);
    const subject =
      this.props.subjectTemplate !== undefined
        ? substitute(this.props.subjectTemplate, variables)
        : undefined;
    return RenderedContent.create(body, subject);
  }

  get templateKey(): string {
    return this.props.templateKey;
  }
  get locale(): string {
    return this.props.locale;
  }
  get subjectTemplate(): string | undefined {
    return this.props.subjectTemplate;
  }
  get bodyTemplate(): string {
    return this.props.bodyTemplate;
  }
}
