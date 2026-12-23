import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { None, type Option, Some } from 'oxide.ts';
import type { Repository } from 'typeorm';
import {
  byInstant,
  type ListPage,
  type ListPageRequest,
  readListPage,
} from '../../config/list-page';
import type { Invitation } from '../domain/invitation.types';
import { OrganizationMapper } from '../organization.mapper';
import { InvitationOrmEntity } from './invitation.orm-entity';
import type { InvitationRepositoryPort } from './invitation.repository.port';

const INVITATIONS_ORDER = byInstant('invitation', 'DESC');

@Injectable()
export class InvitationRepository implements InvitationRepositoryPort {
  constructor(
    @InjectRepository(InvitationOrmEntity)
    private readonly invitations: Repository<InvitationOrmEntity>,
  ) {}

  async findOneById(invitationId: string): Promise<Option<Invitation>> {
    const row = await this.invitations.findOne({ where: { id: invitationId } });
    return row ? Some(OrganizationMapper.toInvitation(row)) : None;
  }

  findPendingForOrganization(
    organizationId: string,
    page: ListPageRequest,
  ): Promise<ListPage<Invitation>> {
    // IDX_invitation_organizationId.
    return this.pendingPage(
      'invitation.organizationId = :organizationId',
      { organizationId },
      page,
    );
  }

  findPendingForEmail(email: string, page: ListPageRequest): Promise<ListPage<Invitation>> {
    // IDX_invitation_email. Better Auth stores the address in lower case.
    return this.pendingPage('invitation.email = :email', { email: email.toLowerCase() }, page);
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
  ): Promise<ListPage<Invitation>> {
    const query = this.invitations
      .createQueryBuilder('invitation')
      .where(where, params)
      .andWhere(`invitation.status = 'pending'`);
    return readListPage(query, INVITATIONS_ORDER, page, OrganizationMapper.toInvitation);
  }
}
