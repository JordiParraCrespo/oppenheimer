import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { AppError } from '@oppenheimer/backend-core';
import { SessionLoaderResolver } from '../../application/session-loader.resolver';
import type { SessionAttentionRepositoryPort } from '../../database/session-attention.repository.port';
import { attentionBuckets } from '../../domain/session-attention.policy';
import { SessionErrors } from '../../domain/sessions.errors';
import { SESSION_ATTENTION_REPOSITORY } from '../../sessions.di-tokens';
import { RecordSessionAttentionCommand } from './record-session-attention.command';

/**
 * Keeps a pane's time on a session the caller can read. The time is the
 * person's, not the session's: nothing goes in the session's log. A span
 * another person or another session wrote is answered as not found, so a span
 * id cannot be probed or overwritten.
 */
@CommandHandler(RecordSessionAttentionCommand)
export class RecordSessionAttentionCommandHandler
  implements ICommandHandler<RecordSessionAttentionCommand, void>
{
  constructor(
    private readonly loader: SessionLoaderResolver,
    @Inject(SESSION_ATTENTION_REPOSITORY)
    private readonly attention: SessionAttentionRepositoryPort,
  ) {}

  async execute(command: RecordSessionAttentionCommand): Promise<void> {
    const session = await this.loader.find(command.scope, command.sessionId);
    const buckets = attentionBuckets(command.buckets, new Date());
    const recorded = await this.attention.record(
      {
        organizationId: session.organizationId,
        userId: command.scope.userId,
        sessionId: session.id,
      },
      command.spanId,
      buckets,
    );
    if (!recorded) {
      throw new AppError(SessionErrors.NOT_FOUND, {
        detail: `No span ${command.spanId} of yours on session ${session.slug}`,
      });
    }
  }
}
