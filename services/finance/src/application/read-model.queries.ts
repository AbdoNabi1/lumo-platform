import type { UseCase } from "@platform/application";
import { err, ok, type Result } from "@platform/types";
import { type DomainError, NotFoundError, UnexpectedError } from "@platform/utils";
import type {
  ReadModelFilter,
  ReadModelPage,
  ReadModelStore,
} from "../read-models/read-model-store";
import type { SecurityPort } from "../ports";
import { authorize } from "./security";
import type { CommandActor } from "./reference-data.commands";

export interface GetReadModelInput extends CommandActor {
  readonly model: string;
  readonly key: string;
}

export interface ListReadModelInput extends CommandActor {
  readonly model: string;
}

export interface ReadModelQueryDeps {
  readonly store: ReadModelStore;
  readonly security: SecurityPort;
}

/**
 * Reads a materialised read model by key (CQRS query side, `finance:read`). Read-only: it never writes
 * or recomputes — it returns exactly what the projection service materialised from the ledger. A
 * missing key is a `NotFoundError` (fail-closed, no silent empty).
 */
export class GetReadModel<T> implements UseCase<GetReadModelInput, T, DomainError> {
  constructor(private readonly deps: ReadModelQueryDeps) {}

  async execute(input: GetReadModelInput): Promise<Result<T, DomainError>> {
    const authorized = await authorize(this.deps.security, input.subject, `finance.read_model:${input.model}`, "finance:read");
    if (!authorized.ok) return err(authorized.error);
    const found = await this.deps.store.get<T>(input.model, input.key);
    if (!found.ok) return err(new UnexpectedError("Read-model store error", { cause: found.error }));
    if (found.value === null) {
      return err(new NotFoundError("Read model not found", { context: { model: input.model, key: input.key } }));
    }
    return ok(found.value);
  }
}

/** Lists all materialised read models of a kind (CQRS query side, `finance:read`). */
export class ListReadModel<T> implements UseCase<ListReadModelInput, readonly T[], DomainError> {
  constructor(private readonly deps: ReadModelQueryDeps) {}

  async execute(input: ListReadModelInput): Promise<Result<readonly T[], DomainError>> {
    const authorized = await authorize(this.deps.security, input.subject, `finance.read_model_list:${input.model}`, "finance:read");
    if (!authorized.ok) return err(authorized.error);
    const listed = await this.deps.store.list<T>(input.model);
    if (!listed.ok) return err(new UnexpectedError("Read-model store error", { cause: listed.error }));
    return ok(listed.value);
  }
}

export interface QueryReadModelInput extends CommandActor {
  readonly model: string;
  readonly filter?: ReadModelFilter;
  readonly sort?: string;
  readonly order?: "asc" | "desc";
  readonly limit?: number;
  readonly cursor?: string;
}

/**
 * Paginated, filtered, sorted read of a materialised read model (CQRS query side, `finance:read`). The
 * store (in-memory or ClickHouse) applies filter → sort → cursor pagination; this use case only
 * authorizes and forwards. Read-only; never recomputes.
 */
export class QueryReadModel<T> implements UseCase<QueryReadModelInput, ReadModelPage<T>, DomainError> {
  constructor(private readonly deps: ReadModelQueryDeps) {}

  async execute(input: QueryReadModelInput): Promise<Result<ReadModelPage<T>, DomainError>> {
    const authorized = await authorize(this.deps.security, input.subject, `finance.read_model_query:${input.model}`, "finance:read");
    if (!authorized.ok) return err(authorized.error);
    const page = await this.deps.store.query<T>(input.model, {
      filter: input.filter,
      sort: input.sort,
      order: input.order,
      limit: input.limit,
      cursor: input.cursor,
    });
    if (!page.ok) return err(new UnexpectedError("Read-model store error", { cause: page.error }));
    return ok(page.value);
  }
}
