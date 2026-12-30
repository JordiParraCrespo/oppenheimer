import { Inject, Injectable } from '@nestjs/common';
import { BOT_ATTENDED_ORIGINS, BOT_NOTICE_TEXT_MAX } from '@oppenheimer/shared';
import { z } from 'zod';
import {
  type BotToolArea,
  type BotToolDefinition,
  BotToolRefusal,
  defineBotTool,
} from '../../../../application/tools/bot-tool.factory';
import {
  QUIET_TOOL,
  quietTurnAnswer,
  WORTH_SAYING,
} from '../../../../domain/follow-ups/bot-routine.policy';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';
import type { BotNoticeRepositoryPort } from '../../database/bot-notice.repository.port';
import { BotNoticeEntity } from '../../domain/notices/bot-notice.entity';
import {
  BOT_NOTICES_PER_TURN,
  noticeSent,
  noticesSpent,
  urgentNoticeSent,
} from '../../domain/notices/bot-notice.policy';
import { BOT_NOTICE_REPOSITORY } from '../../work.di-tokens';
import { BotUrgentNoticeResolver } from './bot-urgent-notice.resolver';

/** The longest line `checked` may give. */
const QUIET_CHECKED_MAX = 200;

const nothingToReportInput = z.object({
  checked: z
    .string()
    .trim()
    .max(QUIET_CHECKED_MAX)
    .optional()
    .describe(promptText('core/tools-notice.nothing-to-report-checked')),
});

const notifyInput = z.object({
  text: z
    .string()
    .trim()
    .min(1)
    .max(BOT_NOTICE_TEXT_MAX)
    .describe(promptText('core/tools-notice.notify-text')),
  urgent: z.boolean().optional().describe(promptText('core/tools-notice.notify-urgent')),
});

/**
 * How a bot that works on its own tells the person something, or that there is
 * nothing to tell. `notify` is a line for the person's Inbox, the bot's `runner
 * sessions notify`: a reply shows only in the bot's chat, which the person may
 * not be watching. It asks nothing and reaches nothing outside Oppenheimer, so
 * it never asks first; a bot keeps one notice, its latest. An `urgent` one
 * also goes to the owner's own chat on the channel the bot's settings chose,
 * where this bot answers them (`BotUrgentNoticeResolver`): the owner chose
 * that channel and talks to the bot there, so it asks first no more than the
 * Inbox line does. `nothing_to_report`
 * is a turn nobody is waiting on (a heartbeat, a wake) ending quietly: a tool,
 * so it cannot be mistaken for prose, and never offered where a person waits
 * for an answer.
 */
@Injectable()
export class BotNoticeToolsFactory implements BotToolArea {
  /** Where Settings → Permissions lists these tools. */
  readonly group = 'self' as const;

  constructor(
    @Inject(BOT_NOTICE_REPOSITORY) private readonly notices: BotNoticeRepositoryPort,
    private readonly urgent: BotUrgentNoticeResolver,
  ) {}

  definitions(): readonly BotToolDefinition[] {
    return [
      defineBotTool({
        name: 'notify',
        scope: 'bots:write',
        description: promptText('core/tools-notice.notify', {
          worthSaying: WORTH_SAYING,
          noticeTextMax: String(BOT_NOTICE_TEXT_MAX),
          noticesPerTurn: String(BOT_NOTICES_PER_TURN),
        }),
        input: notifyInput,
        run: async (input, context) => {
          if (!context.budget.take('notify', BOT_NOTICES_PER_TURN)) {
            throw new BotToolRefusal(noticesSpent());
          }
          await this.notices.put(
            BotNoticeEntity.send({
              organizationId: context.organizationId,
              botId: context.botId,
              text: input.text,
            }),
          );
          if (!input.urgent) return noticeSent();
          return urgentNoticeSent(await this.urgent.send(context.owner, context.botId, input.text));
        },
      }),
      defineBotTool({
        name: QUIET_TOOL,
        scope: 'bots:read',
        notOn: BOT_ATTENDED_ORIGINS,
        description: promptText('core/tools-notice.quiet-tool', {
          checkedMax: String(QUIET_CHECKED_MAX),
        }),
        input: nothingToReportInput,
        run: async () => quietTurnAnswer(),
      }),
    ];
  }
}
