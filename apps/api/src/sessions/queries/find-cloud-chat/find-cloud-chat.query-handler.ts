import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { SessionNoCloudChatError } from '../../application/session-errors.factory';
import { SessionLoaderResolver } from '../../application/session-loader.resolver';
import type { SessionCloudChatRepositoryPort } from '../../database/session-cloud-chat.repository.port';
import { hasCloudChat } from '../../domain/cloud/cloud-chat.policy';
import type { CloudChatResponseDto } from '../../dtos/session-cloud-chat.response.dto';
import { SessionCloudChatResponseMapper } from '../../dtos/session-cloud-chat-response.mapper';
import { SESSION_CLOUD_CHAT_REPOSITORY } from '../../sessions.di-tokens';
import { FindCloudChatQuery } from './find-cloud-chat.query';

/** Replies a chat lists: far more than a person types in one session. */
const MAX_REPLIES = 500;

/**
 * A Claude Code cloud session's chat as its hooks keep it: the transcript
 * lines from `from` on, and every reply typed here with whether its Stop
 * hook has collected it. The session is read in the caller's scope first,
 * which is the authorization.
 */
@QueryHandler(FindCloudChatQuery)
export class FindCloudChatQueryHandler
  implements IQueryHandler<FindCloudChatQuery, CloudChatResponseDto>
{
  constructor(
    private readonly loader: SessionLoaderResolver,
    @Inject(SESSION_CLOUD_CHAT_REPOSITORY)
    private readonly chat: SessionCloudChatRepositoryPort,
  ) {}

  async execute(query: FindCloudChatQuery): Promise<CloudChatResponseDto> {
    const session = await this.loader.find(query.scope, query.sessionId);
    if (!hasCloudChat(session)) {
      throw new SessionNoCloudChatError({
        detail: `Session ${session.slug} is not a Claude Code cloud session`,
      });
    }
    // The source first: lines read after a switch to the extension's are the
    // extension's, so a reader told `hook` never takes them for the hook's.
    const { organizationId } = session;
    const source = await this.chat.findSource(organizationId, session.id);
    const [before, lines, replies] = await Promise.all([
      query.from === undefined
        ? 0
        : this.chat.countLinesBefore(organizationId, session.id, query.from),
      this.chat.findLines(organizationId, session.id, query.from, query.limit),
      this.chat.findReplies(organizationId, session.id, MAX_REPLIES),
    ]);
    return SessionCloudChatResponseMapper.toChat(query.from, source, before, lines, replies);
  }
}
