import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import type { HostAccessPort } from '../../../../../hosts/application/access/host-access.port';
import { HOST_ACCESS } from '../../../../../hosts/hosts.di-tokens';
import type { SessionLoaderPort } from '../../../../application/session-loader.port';
import { SESSION_LOADER } from '../../../../sessions.di-tokens';
import type { SessionShareRepositoryPort } from '../../database/session-share.repository.port';
import { SessionShareEntity } from '../../domain/session-share.entity';
import { SESSION_SHARE_REPOSITORY } from '../../sharing.di-tokens';
import { PutSessionShareCommand } from './put-session-share.command';

/**
 * Shares a live session, or replaces how it is shared, keeping its address.
 * Sharing is opening a terminal for somebody else, so it asks what opening
 * one asks: the session in the caller's scope and not closed, and its host
 * still the caller's to use. The share then acts as this caller.
 */
@CommandHandler(PutSessionShareCommand)
export class PutSessionShareCommandHandler
  implements ICommandHandler<PutSessionShareCommand, string>
{
  constructor(
    @Inject(SESSION_LOADER)
    private readonly loader: SessionLoaderPort,
    @Inject(HOST_ACCESS)
    private readonly hosts: HostAccessPort,
    @Inject(SESSION_SHARE_REPOSITORY)
    private readonly shares: SessionShareRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute(command: PutSessionShareCommand): Promise<string> {
    const session = await this.loader.requireLiveOnHost(command.scope, command.sessionId);
    await this.hosts.assertUsable(command.scope, session.hostId);

    // Always a new share: the write keeps the address of the one there is. Loading
    // that one first would bring its address back after a stop in between.
    const stored = await this.shares.upsert(
      SessionShareEntity.share({
        organizationId: session.organizationId,
        sessionId: session.id,
        sharedByUserId: command.userId,
        settings: command.share,
        now: this.clock.now().toDate(),
      }),
    );
    return stored.id;
  }
}
