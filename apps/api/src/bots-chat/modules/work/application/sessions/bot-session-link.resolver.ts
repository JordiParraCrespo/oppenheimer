import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { SessionId } from '@oppenheimer/shared';
import { type BotToolCallContext, inChannel } from '../../../../application/tools/bot-tool.factory';
import { sessionLink } from '../../domain/sessions/bot-session-link.policy';

/**
 * A session's console link, for every tool that names a session: the one
 * reader of `app.frontendUrl` for it, and the one place that decides a
 * channel turn is owed the link in words because its chat draws no button.
 */
@Injectable()
export class BotSessionLinkResolver {
  constructor(private readonly config: ConfigService) {}

  /** The session's console page. */
  link(sessionId: SessionId): string {
    return sessionLink(this.config.getOrThrow<string>('app.frontendUrl'), sessionId);
  }

  /** The link the bot must write itself, on a channel turn; null where the console draws its button. */
  forTurn(context: BotToolCallContext, sessionId: SessionId): string | null {
    return inChannel(context) ? this.link(sessionId) : null;
  }
}
