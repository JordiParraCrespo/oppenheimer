import type { IncomingHttpHeaders } from 'node:http';
import { Injectable } from '@nestjs/common';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import { auth } from '../../auth/infrastructure/better-auth.config';
import { betterAuthHeaders } from '../../auth/infrastructure/better-auth.util';
import type {
  WorkspaceMemberResponseDto,
  WorkspaceResponseDto,
} from '../dtos/workspace.response.dto';
import { OrganizationAuthMapper } from './organization-auth.mapper';
import { invokeOrganizationApi } from './organization-error.util';
import type { RosterWorkspace, WorkspaceAuthPort } from './workspace-auth.port';

@Injectable()
export class WorkspaceAuthGateway implements WorkspaceAuthPort {
  async create(
    headers: IncomingHttpHeaders,
    input: { name: string; organizationId?: OrganizationId },
  ): Promise<WorkspaceResponseDto> {
    const result = await invokeOrganizationApi(() =>
      auth.api.createTeam({
        body: { name: input.name, organizationId: input.organizationId },
        headers: betterAuthHeaders(headers),
      }),
    );
    return OrganizationAuthMapper.toWorkspace(result);
  }

  async rename(
    headers: IncomingHttpHeaders,
    teamId: string,
    name: string,
  ): Promise<WorkspaceResponseDto> {
    const result = await invokeOrganizationApi(() =>
      auth.api.updateTeam({
        body: { teamId, data: { name } },
        headers: betterAuthHeaders(headers),
      }),
    );
    return OrganizationAuthMapper.toWorkspace(result);
  }

  async remove(headers: IncomingHttpHeaders, teamId: string): Promise<void> {
    await invokeOrganizationApi(() =>
      auth.api.removeTeam({ body: { teamId }, headers: betterAuthHeaders(headers) }),
    );
  }

  async setActive(
    headers: IncomingHttpHeaders,
    teamId: string,
  ): Promise<WorkspaceResponseDto | null> {
    const result = await invokeOrganizationApi(() =>
      auth.api.setActiveTeam({
        body: { teamId },
        headers: betterAuthHeaders(headers),
      }),
    );
    return result ? OrganizationAuthMapper.toWorkspace(result) : null;
  }

  async listForOrganization(
    headers: IncomingHttpHeaders,
    organizationId?: OrganizationId,
  ): Promise<WorkspaceResponseDto[]> {
    const result = await invokeOrganizationApi(() =>
      auth.api.listOrganizationTeams({
        query: organizationId ? { organizationId } : {},
        headers: betterAuthHeaders(headers),
      }),
    );
    return OrganizationAuthMapper.toWorkspaces(result);
  }

  async listForCaller(headers: IncomingHttpHeaders): Promise<RosterWorkspace[]> {
    const result = await invokeOrganizationApi(() =>
      auth.api.listUserTeams({ headers: betterAuthHeaders(headers) }),
    );
    return OrganizationAuthMapper.toWorkspaces(result);
  }

  async listMembers(
    headers: IncomingHttpHeaders,
    teamId: string,
  ): Promise<WorkspaceMemberResponseDto[]> {
    const result = await invokeOrganizationApi(() =>
      auth.api.listTeamMembers({
        query: { teamId },
        headers: betterAuthHeaders(headers),
      }),
    );
    return OrganizationAuthMapper.toWorkspaceMembers(result);
  }

  async addMember(
    headers: IncomingHttpHeaders,
    teamId: string,
    userId: UserId,
  ): Promise<WorkspaceMemberResponseDto> {
    const result = await invokeOrganizationApi(() =>
      auth.api.addTeamMember({
        body: { teamId, userId },
        headers: betterAuthHeaders(headers),
      }),
    );
    return OrganizationAuthMapper.toWorkspaceMember(result);
  }

  async removeMember(headers: IncomingHttpHeaders, teamId: string, userId: UserId): Promise<void> {
    await invokeOrganizationApi(() =>
      auth.api.removeTeamMember({
        body: { teamId, userId },
        headers: betterAuthHeaders(headers),
      }),
    );
  }
}
