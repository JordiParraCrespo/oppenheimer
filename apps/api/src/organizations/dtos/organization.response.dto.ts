import {
  fullOrganizationResponseSchema,
  invitationPageResponseSchema,
  invitationResponseSchema,
  memberResponseSchema,
  memberUserResponseSchema,
  organizationPageMetaSchema,
  organizationPageResponseSchema,
  organizationResponseSchema,
  slugAvailabilityResponseSchema,
} from '@oppenheimer/api-contracts/organizations';
import { createZodDto } from 'nestjs-zod';

export class OrganizationResponseDto extends createZodDto(organizationResponseSchema) {}

export class MemberUserResponseDto extends createZodDto(memberUserResponseSchema) {}

export class MemberResponseDto extends createZodDto(memberResponseSchema) {}

export class InvitationResponseDto extends createZodDto(invitationResponseSchema) {}

export class FullOrganizationResponseDto extends createZodDto(fullOrganizationResponseSchema) {}

export class SlugAvailabilityResponseDto extends createZodDto(slugAvailabilityResponseSchema) {}

/** One page of pending invitations, newest first. */
export class InvitationPageResponseDto extends createZodDto(invitationPageResponseSchema) {}

/** Where a walk down the organizations stands, and which of them the session has selected. */
export class OrganizationPageMetaDto extends createZodDto(organizationPageMetaSchema) {}

/** One page of the organizations a person is a member of, oldest first. */
export class OrganizationPageResponseDto extends createZodDto(organizationPageResponseSchema) {}
