import { UniqueEntityId } from "@platform/domain";
import { Warehouse } from "../domain/warehouse";

export interface WarehouseRow {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly active: boolean;
  readonly version: number;
}

/** Persistence ↔ aggregate mapping for {@link Warehouse}. Mapping only — no I/O. */
export class WarehouseMapper {
  static toRow(warehouse: Warehouse, tenantId: string) {
    return {
      id: warehouse.id.toString(),
      tenantId,
      code: warehouse.code,
      name: warehouse.name,
      active: warehouse.active,
      version: 1,
    };
  }

  static toDomain(row: WarehouseRow): Warehouse {
    return Warehouse.reconstitute(
      UniqueEntityId.from(row.id),
      row.code,
      row.name,
      row.active,
      row.version,
    );
  }
}
