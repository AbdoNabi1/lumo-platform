import type { UseCase } from "@platform/application";
import type { Clock, IdGenerator } from "@platform/contracts";
import { UniqueEntityId } from "@platform/domain";
import type { TransactionalUnitOfWork } from "@platform/repository";
import { err, ok, type Result } from "@platform/types";
import { ConflictError, type DomainError, NotFoundError } from "@platform/utils";
import { User } from "../domain/user";
import type { UserRepository } from "../domain/access-repositories";
import { Email } from "../domain/value-objects/email";

export interface UserUseCaseDeps {
  readonly users: UserRepository;
  readonly unitOfWork: TransactionalUnitOfWork<unknown>;
  readonly idGenerator: IdGenerator;
  readonly clock: Clock;
  /** Tenant the created identity belongs to (ADR-0008 — a reference; Identity does not own tenancy). */
  readonly tenantId: string;
}

export interface CreateUserInput {
  readonly email: string;
  readonly name: string;
}
export interface UserOutput {
  readonly userId: string;
}

/** Creates a platform user. Email is the natural key and must be unique within the tenant. */
export class CreateUser implements UseCase<CreateUserInput, UserOutput, DomainError> {
  private readonly deps: UserUseCaseDeps;
  constructor(deps: UserUseCaseDeps) {
    this.deps = deps;
  }

  async execute(input: CreateUserInput): Promise<Result<UserOutput, DomainError>> {
    const email = Email.create(input.email);
    if (!email.ok) return err(email.error);

    return this.deps.unitOfWork.run<Result<UserOutput, DomainError>>(async (tx) => {
      const existing = await this.deps.users.findByEmail(email.value.value, tx);
      if (existing !== null) {
        return err(new ConflictError("A user with this email already exists"));
      }
      const id = UniqueEntityId.from(this.deps.idGenerator.generate());
      const user = User.create(
        id,
        email.value,
        input.name,
        this.deps.tenantId,
        this.deps.idGenerator.generate(),
        this.deps.clock.now(),
      );
      if (!user.ok) return err(user.error);
      await this.deps.users.save(user.value, tx);
      return ok({ userId: id.toString() });
    });
  }
}

export interface RenameUserInput {
  readonly userId: string;
  readonly name: string;
}

/** Renames a user's display name. */
export class RenameUser implements UseCase<RenameUserInput, UserOutput, DomainError> {
  private readonly deps: UserUseCaseDeps;
  constructor(deps: UserUseCaseDeps) {
    this.deps = deps;
  }

  async execute(input: RenameUserInput): Promise<Result<UserOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<UserOutput, DomainError>>(async (tx) => {
      const user = await this.deps.users.findById(input.userId, tx);
      if (user === null) return err(new NotFoundError("User not found"));
      const renamed = user.rename(input.name, this.deps.idGenerator.generate(), this.deps.clock.now());
      if (!renamed.ok) return err(renamed.error);
      await this.deps.users.save(user, tx);
      return ok({ userId: input.userId });
    });
  }
}

export interface DeactivateUserInput {
  readonly userId: string;
  readonly reason: string;
}

/** Deactivates a user (Identity never hard-deletes an identity — audit + referential integrity). */
export class DeactivateUser implements UseCase<DeactivateUserInput, UserOutput, DomainError> {
  private readonly deps: UserUseCaseDeps;
  constructor(deps: UserUseCaseDeps) {
    this.deps = deps;
  }

  async execute(input: DeactivateUserInput): Promise<Result<UserOutput, DomainError>> {
    return this.deps.unitOfWork.run<Result<UserOutput, DomainError>>(async (tx) => {
      const user = await this.deps.users.findById(input.userId, tx);
      if (user === null) return err(new NotFoundError("User not found"));
      const deactivated = user.deactivate(
        input.reason,
        this.deps.idGenerator.generate(),
        this.deps.clock.now(),
      );
      if (!deactivated.ok) return err(deactivated.error);
      await this.deps.users.save(user, tx);
      return ok({ userId: input.userId });
    });
  }
}
