import { ApiProperty } from '@nestjs/swagger';
import { ListPageResponseDto } from '../../config/list-page.dto';

/** Response contract for a workspace (Better Auth team) inside an organization. */
export class WorkspaceResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty()
  organizationId!: string;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty({ nullable: true, type: Date })
  updatedAt!: Date | null;
}

export class WorkspaceMemberResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  teamId!: string;

  @ApiProperty()
  userId!: string;

  @ApiProperty()
  createdAt!: Date;
}

/** One page of workspaces, oldest first. */
export class WorkspacePageResponseDto extends ListPageResponseDto(WorkspaceResponseDto) {}
