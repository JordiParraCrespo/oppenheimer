import { ApiProperty } from '@nestjs/swagger';
import { PaginatedResponseDto } from '@oppenheimer/backend-core';
import { ListPageMetaDto, ListPageResponseDto } from '../../config/list-page.dto';

export class OrganizationResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  slug!: string;

  @ApiProperty({ nullable: true, type: String })
  logo!: string | null;

  @ApiProperty({
    nullable: true,
    type: 'object',
    additionalProperties: true,
    description: 'Free-form JSON metadata.',
  })
  metadata!: Record<string, unknown> | null;

  @ApiProperty()
  createdAt!: Date;
}

export class MemberUserResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  email!: string;

  @ApiProperty({ nullable: true, type: String })
  image!: string | null;

  @ApiProperty()
  firstName!: string;

  @ApiProperty()
  lastName!: string;

  @ApiProperty()
  isActive!: boolean;

  @ApiProperty()
  emailVerified!: boolean;
}

export class MemberResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  organizationId!: string;

  @ApiProperty()
  userId!: string;

  @ApiProperty({
    description: 'Organization role (owner | admin | member | custom).',
  })
  role!: string;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty({ nullable: true, type: MemberUserResponseDto })
  user!: MemberUserResponseDto | null;
}

export class InvitationResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  organizationId!: string;

  @ApiProperty()
  email!: string;

  @ApiProperty({ nullable: true, type: String })
  role!: string | null;

  @ApiProperty({ description: 'pending | accepted | rejected | canceled.' })
  status!: string;

  @ApiProperty({ nullable: true, type: String })
  teamId!: string | null;

  @ApiProperty()
  inviterId!: string;

  @ApiProperty()
  expiresAt!: Date;

  @ApiProperty()
  createdAt!: Date;
}

export class FullOrganizationResponseDto extends OrganizationResponseDto {
  @ApiProperty({ type: [MemberResponseDto] })
  members!: MemberResponseDto[];

  @ApiProperty({ type: [InvitationResponseDto] })
  invitations!: InvitationResponseDto[];

  @ApiProperty({
    type: 'array',
    items: { type: 'object', additionalProperties: true },
    description: 'Workspaces (Better Auth teams) in this organization.',
  })
  teams!: Record<string, unknown>[];
}

export class SlugAvailabilityResponseDto {
  @ApiProperty({ description: 'True when the slug is available.' })
  available!: boolean;
}

/** One page of pending invitations, newest first. */
export class InvitationPageResponseDto extends ListPageResponseDto(InvitationResponseDto) {}

/** Where a walk down the organizations stands, and which of them the session has selected. */
export class OrganizationPageMetaDto extends ListPageMetaDto {
  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'The organization the session has selected, on every page alike: the list is ordered by age, not with it first. Null when none is, or when the credential may not see it.',
  })
  activeOrganizationId!: string | null;
}

/** One page of the organizations a person is a member of, oldest first. */
export class OrganizationPageResponseDto extends PaginatedResponseDto(
  OrganizationResponseDto,
  OrganizationPageMetaDto,
) {}
