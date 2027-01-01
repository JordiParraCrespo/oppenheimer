import type { IncomingHttpHeaders } from 'node:http';
import { Injectable } from '@nestjs/common';
import type { InviteMemberDto, OrganizationId } from '@oppenheimer/shared';
import { auth } from '../../auth/infrastructure/better-auth.config';
import { betterAuthHeaders, unwrap } from '../../auth/infrastructure/better-auth.util';
import type { InvitationResponseDto } from '../dtos/organization.response.dto';
import type {
  AcceptedInvitation,
  InvitationAuthPort,
  RosterInvitation,
} from './invitation-auth.port';
import { OrganizationAuthMapper } from './organization-auth.mapper';
import { invokeOrganizationApi } from './organization-error.util';

@Injectable()
export class InvitationAuthGateway implements InvitationAuthPort {
  async invite(
    headers: IncomingHttpHeaders,
    organizationId: OrganizationId,
    input: InviteMemberDto,
  ): Promise<InvitationResponseDto> {
    const result = await invokeOrganizationApi(() =>
      auth.api.createInvitation({
        body: {
          email: input.email,
          role: input.role,
          organizationId,
          teamId: input.teamId,
        },
        headers: betterAuthHeaders(headers),
      }),
    );
    return OrganizationAuthMapper.toInvitation(result);
  }

  async accept(headers: IncomingHttpHeaders, invitationId: string): Promise<AcceptedInvitation> {
    const result = await invokeOrganizationApi(() =>
      auth.api.acceptInvitation({
        body: { invitationId },
        headers: betterAuthHeaders(headers),
      }),
    );
    return OrganizationAuthMapper.toAcceptedInvitation(result);
  }

  async reject(headers: IncomingHttpHeaders, invitationId: string): Promise<InvitationResponseDto> {
    const result = await invokeOrganizationApi(() =>
      auth.api.rejectInvitation({
        body: { invitationId },
        headers: betterAuthHeaders(headers),
      }),
    );
    return OrganizationAuthMapper.toInvitation(unwrap(result, 'invitation'));
  }

  async cancel(headers: IncomingHttpHeaders, invitationId: string): Promise<InvitationResponseDto> {
    const result = await invokeOrganizationApi(() =>
      auth.api.cancelInvitation({
        body: { invitationId },
        headers: betterAuthHeaders(headers),
      }),
    );
    return OrganizationAuthMapper.toInvitation(result);
  }

  async get(headers: IncomingHttpHeaders, invitationId: string): Promise<InvitationResponseDto> {
    const result = await invokeOrganizationApi(() =>
      auth.api.getInvitation({
        query: { id: invitationId },
        headers: betterAuthHeaders(headers),
      }),
    );
    return OrganizationAuthMapper.toInvitation(result);
  }

  async listForOrganization(
    headers: IncomingHttpHeaders,
    organizationId: OrganizationId,
  ): Promise<InvitationResponseDto[]> {
    const result = await invokeOrganizationApi(() =>
      auth.api.listInvitations({
        query: { organizationId },
        headers: betterAuthHeaders(headers),
      }),
    );
    return OrganizationAuthMapper.toPendingInvitations(result);
  }

  async listForCaller(headers: IncomingHttpHeaders): Promise<RosterInvitation[]> {
    const result = await invokeOrganizationApi(() =>
      auth.api.listUserInvitations({ headers: betterAuthHeaders(headers) }),
    );
    return OrganizationAuthMapper.toPendingInvitations(result);
  }
}
