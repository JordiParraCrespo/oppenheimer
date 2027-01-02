import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { OrganizationId } from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import type { Repository } from 'typeorm';
import {
  byInstant,
  type ListPage,
  type ListPageRequest,
  readListPage,
} from '../../config/list-page';
import type { Invitation } from '../domain/invitation.types';
import { InvitationOrmEntity } from './invitation.orm-entity';
import type { InvitationReader, InvitationRepositoryPort } from './invitation.repository.port';
import { OrganizationMapper } from './organization.mapper';
import { allowOnly } from './organization.repository';

const INVITATIONS_ORDER = byInstant('invitation', 'DESC');

@Injectable()
export class InvitationRepository implements InvitationRepositoryPort {
  constructor(
    @InjectRepository(InvitationOrmEntity)
    private readonly invitations: Repository<InvitationOrmEntity>,
  ) {}

  async findOneById(invitationId: string): Promise<Option<Invitation>> {
    // allow(unscoped-read): the caller has only the invitation's id. Better Auth has let them write that invitation first, `AcceptInvitationCommandHandler` compares its address and membership with theirs, or `CredentialReachPolicy` compares its organization with the credential's pin and answers nothing of it
    const row = await this.invitations.findOne({ where: { id: invitationId } });
    return row ? Some(OrganizationMapper.toInvitation(row)) : None;
  }

  findPendingForOrganization(
    organizationId: OrganizationId,
    page: ListPageRequest,
  ): Promise<ListPage<Invitation>> {
    // IDX_invitation_organizationId.
    return this.pendingPage(
      'invitation.organizationId = :organizationId',
      { organizationId },
      page,
    );
  }

  findPendingForEmail(
    { email, allowed }: InvitationReader,
    page: ListPageRequest,
  ): Promise<ListPage<Invitation>> {
    // IDX_invitation_email. Better Auth stores the address in lower case.
    return this.pendingPage(
      'invitation.email = :email',
      { email: email.toLowerCase() },
      page,
      allowed,
    );
  }

  async reopen(invitationId: string): Promise<void> {
    await this.invitations.update({ id: invitationId, status: 'accepted' }, { status: 'pending' });
  }

  async markAccepted(invitationId: string): Promise<void> {
    await this.invitations.update({ id: invitationId, status: 'pending' }, { status: 'accepted' });
  }

  /** Better Auth keeps an answered or cancelled invitation; only a pending one is listed. */
  private pendingPage(
    where: string,
    params: Record<string, string>,
    page: ListPageRequest,
    allowed: InvitationReader['allowed'] = null,
  ): Promise<ListPage<Invitation>> {
    const query = this.invitations
      .createQueryBuilder('invitation')
      .where(where, params)
      .andWhere(`invitation.status = 'pending'`);
    allowOnly(query, 'invitation.organizationId', allowed);
    return readListPage(query, INVITATIONS_ORDER, page, OrganizationMapper.toInvitation);
  }
}
