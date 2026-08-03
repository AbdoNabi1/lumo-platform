import { z } from "zod";
import { defineRoute, type RouteDefinition } from "@platform/http";
import type { WiredAdmin } from "../composition";

const createUserBody = z.object({ email: z.string().min(1), name: z.string().min(1) });
const renameUserBody = z.object({ name: z.string().min(1) });
const deactivateUserBody = z.object({ reason: z.string().min(1) });
const createOrganizationBody = z.object({ name: z.string().min(1), slug: z.string().min(1) });
const addMembershipBody = z.object({
  userId: z.string().min(1),
  organizationId: z.string().min(1),
  role: z.string().min(1),
});
const changeRoleBody = z.object({ role: z.string().min(1) });

const userIdParams = z.object({ userId: z.string().min(1) });
const organizationIdParams = z.object({ organizationId: z.string().min(1) });
const membershipIdParams = z.object({ membershipId: z.string().min(1) });

/**
 * The v1 admin HTTP surface for the Identity access domain (Sprint 4.1): users, organizations, and
 * their membership graph. Pure delegation to the access facade — zod validates the boundary, the
 * facade authorizes + audits (AdminGuard), Identity owns behavior + presentation. No business logic
 * here. Roles are name references only; permission grants are Keto's, not exposed here (ADR-0007/0023).
 */
export function identityRoutes(admin: WiredAdmin): readonly RouteDefinition[] {
  return [
    defineRoute({
      method: "POST",
      path: "/users",
      version: 1,
      permission: "users:create",
      idempotent: true,
      summary: "Create a platform user",
      schema: { body: createUserBody },
      handle: ({ body, context }) => admin.access.createUser(context.principal, body),
    }),
    defineRoute({
      method: "PATCH",
      path: "/users/:userId",
      version: 1,
      permission: "users:update",
      summary: "Rename a user",
      schema: { params: userIdParams, body: renameUserBody },
      handle: ({ params, body, context }) =>
        admin.access.renameUser(context.principal, { userId: params.userId, name: body.name }),
    }),
    defineRoute({
      method: "POST",
      path: "/users/:userId/deactivate",
      version: 1,
      permission: "users:deactivate",
      idempotent: true,
      summary: "Deactivate a user",
      schema: { params: userIdParams, body: deactivateUserBody },
      handle: ({ params, body, context }) =>
        admin.access.deactivateUser(context.principal, {
          userId: params.userId,
          reason: body.reason,
        }),
    }),
    defineRoute({
      method: "POST",
      path: "/organizations",
      version: 1,
      permission: "organizations:create",
      idempotent: true,
      summary: "Create an organization",
      schema: { body: createOrganizationBody },
      handle: ({ body, context }) => admin.access.createOrganization(context.principal, body),
    }),
    defineRoute({
      method: "POST",
      path: "/organizations/:organizationId/archive",
      version: 1,
      permission: "organizations:archive",
      idempotent: true,
      summary: "Archive an organization",
      schema: { params: organizationIdParams },
      handle: ({ params, context }) =>
        admin.access.archiveOrganization(context.principal, {
          organizationId: params.organizationId,
        }),
    }),
    defineRoute({
      method: "POST",
      path: "/memberships",
      version: 1,
      permission: "memberships:add",
      idempotent: true,
      summary: "Add a user to an organization with a role",
      schema: { body: addMembershipBody },
      handle: ({ body, context }) => admin.access.addMembership(context.principal, body),
    }),
    defineRoute({
      method: "PATCH",
      path: "/memberships/:membershipId",
      version: 1,
      permission: "memberships:change_role",
      summary: "Change a membership's role",
      schema: { params: membershipIdParams, body: changeRoleBody },
      handle: ({ params, body, context }) =>
        admin.access.changeMembershipRole(context.principal, {
          membershipId: params.membershipId,
          role: body.role,
        }),
    }),
  ] as readonly RouteDefinition[];
}
