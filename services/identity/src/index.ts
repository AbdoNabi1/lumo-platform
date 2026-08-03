export { wireIdentity } from "./composition";
export type { IdentityWiringDeps, WiredIdentity } from "./composition";
export { CustomerController } from "./interfaces/customer.controller";
export type { ControllerResponse } from "./interfaces/presenter";
export { Customer } from "./domain/customer";
export type { CustomerRepository } from "./domain/customer-repository";

// Access identity (Sprint 4.1): platform users, organizations, and their membership graph.
// Identity owns *who exists, where they belong, and in what role* — NOT permission evaluation
// (Keto / ADR-0007/0023) nor tenancy (ADR-0008; `tenantId` is a bare reference).
export { User, type UserStatus } from "./domain/user";
export { Organization, type OrganizationStatus } from "./domain/organization";
export { Membership } from "./domain/membership";
export { Email } from "./domain/value-objects/email";
export { OrganizationSlug } from "./domain/value-objects/organization-slug";
export { RoleName } from "./domain/value-objects/role-name";
export type {
  UserRepository,
  OrganizationRepository,
  MembershipRepository,
} from "./domain/access-repositories";
export { AccessController } from "./interfaces/access.controller";
export {
  PrismaUserRepository,
  PrismaOrganizationRepository,
  PrismaMembershipRepository,
  type PrismaAccessRepositoryDeps,
} from "./infrastructure/prisma-access-repositories";
/** Canonical integration events the access identity publishes (runtime-verified by `identityModule`). */
export { IDENTITY_PUBLISHED_EVENTS } from "./infrastructure/identity-event-translator";
export {
  PrismaCustomerRepository,
  type PrismaCustomerRepositoryDeps,
} from "./infrastructure/prisma-customer-repository";
