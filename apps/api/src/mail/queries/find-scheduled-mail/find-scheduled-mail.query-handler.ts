import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import type { KeysetPage } from '@oppenheimer/backend-ddd';
import type { MailSendRepositoryPort } from '../../database/mail-send.repository.port';
import type { MailSendEntity } from '../../domain/mail-send.entity';
import { decodeScheduledMailCursor } from '../../domain/scheduled-mail-cursor.policy';
import { MAIL_SEND_REPOSITORY } from '../../mail.di-tokens';
import { FindScheduledMailQuery } from './find-scheduled-mail.query';

/**
 * Settings → Mail: one page of the caller's scheduled sends still waiting,
 * soonest first, walked by key from the cursor.
 */
@QueryHandler(FindScheduledMailQuery)
export class FindScheduledMailQueryHandler
  implements IQueryHandler<FindScheduledMailQuery, KeysetPage<MailSendEntity>>
{
  constructor(@Inject(MAIL_SEND_REPOSITORY) private readonly sends: MailSendRepositoryPort) {}

  execute({ scope, limit, cursor }: FindScheduledMailQuery): Promise<KeysetPage<MailSendEntity>> {
    const after = cursor ? decodeScheduledMailCursor(cursor) : undefined;
    return this.sends.findScheduledOwn(scope, limit, after);
  }
}
