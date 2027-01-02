import { z } from 'zod';
import { ORGANIZATION_ROLES } from '../constants/index.js';
import { organizationIdSchema, userIdSchema } from './ids.js';
import { absoluteUrlSchema, uuidSchema } from './scalars.js';

/**
 * Request contracts for the organization, member, invitation and workspace
 * routes of `apps/api/src/organizations`, which delegate to the Better Auth
 * organization plugin. Also usable for client-side form validation. Path
 * parameters (org id, member id, invitation id, team id) are validated as UUIDs
 * by the controllers, so only request bodies are modelled here.
 */

/** The longest name of an organization, and of a workspace in one. */
export const ORGANIZATION_NAME_MAX = 100;
export const WORKSPACE_NAME_MAX = 100;

/** The length of the name an organization has in a URL. */
export const ORGANIZATION_SLUG = { min: 2, max: 48 } as const;

const organizationNameSchema = z.string().min(1).max(ORGANIZATION_NAME_MAX);
const workspaceNameSchema = z.string().min(1).max(WORKSPACE_NAME_MAX);

const organizationSlugSchema = z
  .string()
  .min(ORGANIZATION_SLUG.min)
  .max(ORGANIZATION_SLUG.max)
  // No message: a form words it from the issue code (`validation.format`)
  // rather than from English pinned here.
  .regex(/^[a-z0-9-]+$/);

const organizationRole = z.enum([
  ORGANIZATION_ROLES.OWNER,
  ORGANIZATION_ROLES.ADMIN,
  ORGANIZATION_ROLES.MEMBER,
]);

export const createOrganizationSchema = z.object({
  name: organizationNameSchema,
  slug: organizationSlugSchema.optional(),
  logo: absoluteUrlSchema.optional(),
});

export const updateOrganizationSchema = z.object({
  name: organizationNameSchema.optional(),
  slug: organizationSlugSchema.optional(),
  /**
   * `null` clears the mark. Without it there is no way back from a logo that
   * was set once — omitting the key means "leave it alone", which is a
   * different intent and cannot express removal.
   */
  logo: absoluteUrlSchema.nullable().optional(),
});

export const checkSlugSchema = z.object({
  slug: organizationSlugSchema,
});

/**
 * How the member list is narrowed, answered by the server.
 *
 * Both facets are here rather than in the browser because the endpoint is the
 * only place that can see the whole list: a filter applied after a paged
 * response narrows one page and leaves the rest of the matches on the pages
 * nobody looked at.
 */
export const listMembersSchema = z.object({
  /** Case-insensitive match on name, email, organization role or assigned role name. */
  search: z.string().max(200).optional(),
  /**
   * Role facet. A member matches when they hold *any* of these roles, which is
   * the union `user_role` documents as their effective set.
   *
   * Accepts a repeated query parameter (`?roleIds=a&roleIds=b`) or a single
   * value, which is what `URLSearchParams` produces for one selected option.
   */
  roleIds: z
    .union([uuidSchema, z.array(uuidSchema)])
    .transform((value) => [value].flat())
    .optional(),
});

/** Invite a member to an organization (optionally scoped to a team/workspace). */
export const inviteMemberSchema = z.object({
  email: z.string().email(),
  role: organizationRole.default(ORGANIZATION_ROLES.MEMBER),
  teamId: uuidSchema.optional(),
});

/** Directly add an existing user as a member (server-side add, no invitation). */
export const addMemberSchema = z.object({
  userId: userIdSchema,
  role: organizationRole.default(ORGANIZATION_ROLES.MEMBER),
  teamId: uuidSchema.optional(),
});

/** Change a member's organization role (member id is a path parameter). */
export const updateMemberRoleSchema = z.object({
  role: organizationRole,
});

/** Create a workspace (Better Auth team) inside an organization. */
export const createWorkspaceSchema = z.object({
  name: workspaceNameSchema,
  organizationId: organizationIdSchema.optional(),
});

export const updateWorkspaceSchema = z.object({
  name: workspaceNameSchema,
});

/** Add a user to a workspace (user id in the body, team id in the path). */
export const addWorkspaceMemberSchema = z.object({
  userId: userIdSchema,
});

export type CreateOrganizationDto = z.infer<typeof createOrganizationSchema>;
export type UpdateOrganizationDto = z.infer<typeof updateOrganizationSchema>;
export type CheckSlugDto = z.infer<typeof checkSlugSchema>;
export type ListMembersDto = z.output<typeof listMembersSchema>;
export type InviteMemberDto = z.infer<typeof inviteMemberSchema>;
export type AddMemberDto = z.infer<typeof addMemberSchema>;
export type UpdateMemberRoleDto = z.infer<typeof updateMemberRoleSchema>;
export type CreateWorkspaceDto = z.infer<typeof createWorkspaceSchema>;
export type UpdateWorkspaceDto = z.infer<typeof updateWorkspaceSchema>;
export type AddWorkspaceMemberDto = z.infer<typeof addWorkspaceMemberSchema>;
export type OrganizationRole = z.infer<typeof organizationRole>;
