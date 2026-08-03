import { AggregateRoot, ValidationError, type UniqueEntityId } from "@platform/domain";
import { err, ok, type Result } from "@platform/types";
import { TaxClassCreated } from "./events/tax-class-created.event";

const CODE = /^[a-z0-9][a-z0-9_-]*$/;

interface TaxClassProps {
  readonly code: string;
  name: string;
}

/**
 * A tax-class **classification** — a named category (e.g. `standard`, `reduced`, `zero`) a price is
 * assigned to. Pricing owns the class registry; it does NOT own the tax RATE or its calculation (that
 * is Finance, ADR-0024). `code` is unique per tenant. Raises `tax_class.created`.
 */
export class TaxClass extends AggregateRoot<TaxClassProps> {
  static create(
    id: UniqueEntityId,
    code: string,
    name: string,
    eventId: string,
    occurredAt: Date,
  ): Result<TaxClass, ValidationError> {
    const normalizedCode = code.trim().toLowerCase();
    if (!CODE.test(normalizedCode)) {
      return err(
        new ValidationError("Invalid tax class", [
          { field: "code", message: "must be lower-case alphanumeric/underscore/hyphen" },
        ]),
      );
    }
    if (name.trim().length === 0) {
      return err(
        new ValidationError("Invalid tax class", [{ field: "name", message: "must not be empty" }]),
      );
    }
    const taxClass = new TaxClass({ code: normalizedCode, name: name.trim() }, id);
    taxClass.addDomainEvent(
      new TaxClassCreated(
        { eventId, aggregateId: id, occurredAt },
        { code: normalizedCode, name: name.trim() },
      ),
    );
    return ok(taxClass);
  }

  /** Rebuilds a persisted tax class — no events, `version` carried (ADR-0003, G-12). */
  static reconstitute(id: UniqueEntityId, code: string, name: string, version: number): TaxClass {
    return new TaxClass({ code, name }, id, version);
  }

  rename(name: string): Result<void, ValidationError> {
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      return err(
        new ValidationError("Invalid tax class", [{ field: "name", message: "must not be empty" }]),
      );
    }
    this.props.name = trimmed;
    return ok(undefined);
  }

  get code(): string {
    return this.props.code;
  }

  get name(): string {
    return this.props.name;
  }
}
