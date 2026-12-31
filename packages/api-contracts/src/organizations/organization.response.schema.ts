import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { listPageMetaSchema, pageSchema } from '../common/index.js';

export const organizationResponseSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    slug: z.string(),
    logo: z.string().nullable().meta({ description: 'Null when none is set.' }),
    metadata: z
      .record(z.string(), z.unknown())
      .nullable()
      .meta({ description: 'Free-form JSON metadata. Null when there is none.' }),
    createdAt: instantSchema,
  })
  .meta({ id: 'OrganizationResponseDto' });

export const memberUserResponseSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    email: z.string(),
    image: z
      .string()
      .nullable()
      .meta({ description: 'The account’s picture; null when it has none.' }),
    firstName: z.string(),
    lastName: z.string(),
    isActive: z.boolean(),
    emailVerified: z.boolean(),
  })
  .meta({ id: 'MemberUserResponseDto' });

export const memberResponseSchema = z
  .object({
    id: z.string(),
    organizationId: z.string(),
    userId: z.string(),
    role: z.string().meta({ description: 'Organization role (owner | admin | member | custom).' }),
    createdAt: instantSchema,
    user: memberUserResponseSchema
      .nullable()
      .meta({ description: 'The account behind the membership; null when it was not found.' }),
  })
  .meta({ id: 'MemberResponseDto' });

export const invitationResponseSchema = z
  .object({
    id: z.string(),
    organizationId: z.string(),
    email: z.string(),
    role: z
      .string()
      .nullable()
      .meta({ description: 'The role an acceptance gives; null when the invitation names none.' }),
    status: z.string().meta({ description: 'pending | accepted | rejected | canceled.' }),
    teamId: z
      .string()
      .nullable()
      .meta({ description: 'The workspace it also invites to; null when it names none.' }),
    inviterId: z.string(),
    expiresAt: instantSchema,
    createdAt: instantSchema,
  })
  .meta({ id: 'InvitationResponseDto' });

export const fullOrganizationResponseSchema = organizationResponseSchema
  .extend({
    members: z.array(memberResponseSchema),
    invitations: z.array(invitationResponseSchema),
    teams: z
      .array(z.record(z.string(), z.unknown()))
      .meta({ description: 'Workspaces (Better Auth teams) in this organization.' }),
  })
  .meta({ id: 'FullOrganizationResponseDto' });

export const slugAvailabilityResponseSchema = z
  .object({
    available: z.boolean().meta({ description: 'True when the slug is available.' }),
  })
  .meta({ id: 'SlugAvailabilityResponseDto' });

/** One page of pending invitations, newest first. */
export const invitationPageResponseSchema = pageSchema(
  invitationResponseSchema,
  listPageMetaSchema,
).meta({ id: 'InvitationPageResponseDto' });

/** Where a walk down the organizations stands, and which of them the session has selected. */
export const organizationPageMetaSchema = listPageMetaSchema
  .extend({
    activeOrganizationId: uuidSchema.nullable().meta({
      description:
        'The organization the session has selected, on every page alike: the list is ordered by age, not with it first. Null when none is, or when the credential may not see it.',
    }),
  })
  .meta({ id: 'OrganizationPageMetaDto' });

/** One page of the organizations a person is a member of, oldest first. */
export const organizationPageResponseSchema = pageSchema(
  organizationResponseSchema,
  organizationPageMetaSchema,
).meta({ id: 'OrganizationPageResponseDto' });
