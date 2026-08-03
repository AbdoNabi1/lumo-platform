import {
  AggregateRoot,
  BusinessRuleError,
  ValidationError,
  type UniqueEntityId,
} from "@platform/domain";
import { err, ok, type Result } from "@platform/types";
import { WarehouseDeactivated } from "./events/warehouse-deactivated.event";
import { WarehouseRegistered } from "./events/warehouse-registered.event";

const CODE = /^[a-z0-9][a-z0-9-]*$/;

interface WarehouseProps {
  readonly code: string;
  name: string;
  active: boolean;
}

/**
 * A stock location (warehouse) — the registry entity behind `InventoryItem.warehouseId`. Identity owns
 * the warehouse's existence, its human `code` (unique per tenant), name, and active flag. It owns NO
 * stock itself (that is `InventoryItem`) and no product/pricing data. `deactivated` is terminal. Raises
 * `inventory.warehouse.{registered,deactivated}`.
 */
export class Warehouse extends AggregateRoot<WarehouseProps> {
  static register(
    id: UniqueEntityId,
    code: string,
    name: string,
    eventId: string,
    occurredAt: Date,
  ): Result<Warehouse, ValidationError> {
    const normalizedCode = code.trim().toLowerCase();
    if (!CODE.test(normalizedCode)) {
      return err(
        new ValidationError("Invalid warehouse", [
          { field: "code", message: "must be lower-case alphanumeric/hyphen" },
        ]),
      );
    }
    if (name.trim().length === 0) {
      return err(
        new ValidationError("Invalid warehouse", [{ field: "name", message: "must not be empty" }]),
      );
    }
    const warehouse = new Warehouse({ code: normalizedCode, name: name.trim(), active: true }, id);
    warehouse.addDomainEvent(
      new WarehouseRegistered(
        { eventId, aggregateId: id, occurredAt },
        { code: normalizedCode, name: name.trim() },
      ),
    );
    return ok(warehouse);
  }

  /** Rebuilds a persisted warehouse — no events raised, `version` carried for optimistic locking (G-12). */
  static reconstitute(
    id: UniqueEntityId,
    code: string,
    name: string,
    active: boolean,
    version: number,
  ): Warehouse {
    return new Warehouse({ code, name, active }, id, version);
  }

  rename(name: string): Result<void, ValidationError> {
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      return err(
        new ValidationError("Invalid warehouse", [{ field: "name", message: "must not be empty" }]),
      );
    }
    this.props.name = trimmed;
    return ok(undefined);
  }

  deactivate(eventId: string, occurredAt: Date): Result<void, BusinessRuleError> {
    if (!this.props.active) {
      return err(new BusinessRuleError("Warehouse is already deactivated"));
    }
    this.props.active = false;
    this.addDomainEvent(
      new WarehouseDeactivated(
        { eventId, aggregateId: this.id, occurredAt },
        { code: this.props.code },
      ),
    );
    return ok(undefined);
  }

  get code(): string {
    return this.props.code;
  }

  get name(): string {
    return this.props.name;
  }

  get active(): boolean {
    return this.props.active;
  }
}
