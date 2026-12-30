import type { AccessScope } from '@oppenheimer/backend-authz';
import type { ListPage, ListPageRequest } from '../../../../config/list-page';
import type { BotNoticeEntity } from '../domain/notices/bot-notice.entity';

/** One bot's latest notice, with the name of the bot that sent it. */
export interface NamedBotNotice {
  notice: BotNoticeEntity;
  botName: string;
}

export interface BotNoticeRepositoryPort {
  /**
   * Stores the bot's notice in place of its last one, under the notice's
   * own (new) id, with the event that announces it.
   */
  put(notice: BotNoticeEntity): Promise<void>;

  /**
   * The caller's workspace's notices, every one: one per bot at most
   * (`UQ_bot_notice_bot`), so as many as the bots the caller may read. Newest
   * first, each with its bot's name, read in the same query.
   */
  findInWorkspace(scope: AccessScope): Promise<NamedBotNotice[]>;

  /** One page of the same notices, and how many there are in all. */
  findWorkspacePage(scope: AccessScope, page: ListPageRequest): Promise<ListPage<NamedBotNotice>>;
}
