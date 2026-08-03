import { ValueObject } from "@platform/domain";

interface RenderedContentProps {
  readonly subject?: string;
  readonly body: string;
}

/** The result of rendering a template with variables — the message actually handed to a provider port. */
export class RenderedContent extends ValueObject<RenderedContentProps> {
  static create(body: string, subject?: string): RenderedContent {
    return new RenderedContent({ body, ...(subject !== undefined ? { subject } : {}) });
  }

  get subject(): string | undefined {
    return this.props.subject;
  }
  get body(): string {
    return this.props.body;
  }
}
