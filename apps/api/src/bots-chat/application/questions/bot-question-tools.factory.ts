import { Inject, Injectable } from '@nestjs/common';
import {
  BOT_QUESTION_HEADER_MAX,
  BOT_QUESTION_OPTION_DESCRIPTION_MAX,
  BOT_QUESTION_OPTION_LABEL_MAX,
  BOT_QUESTION_OPTIONS_MAX,
  BOT_QUESTION_OPTIONS_MIN,
  BOT_QUESTION_TEXT_MAX,
  BOT_QUESTIONS_MAX,
  botQuestionsSchema,
} from '@oppenheimer/shared';
import { z } from 'zod';
import { BOT_QUESTION_REPOSITORY, BOT_STREAM } from '../../bots-chat.di-tokens';
import type { BotQuestionRepositoryPort } from '../../database/bot-question.repository.port';
import { BotQuestionEntity } from '../../domain/questions/bot-question.entity';
import {
  askedQuestions,
  questionsSummary,
  waitingForAnswer,
} from '../../domain/questions/bot-question.policy';
import { promptText } from '../../domain/tools/bot-prompt-text.policy';
import type { BotStreamPort } from '../../infrastructure/bot-stream.port';
import {
  type BotToolArea,
  type BotToolDefinition,
  CARD_WAITING,
  defineBotTool,
  notDone,
} from '../tools/bot-tool.factory';

/** The questions `ask_user` puts to the person, the shape of Claude Code's `AskUserQuestion`. */
const askUserInput = z.object({
  questions: z
    .array(
      z.object({
        header: z
          .string()
          .max(BOT_QUESTION_HEADER_MAX)
          .optional()
          .describe(promptText('core/tools-questions.ask-user-questions-header')),
        question: z
          .string()
          .trim()
          .min(1)
          .max(BOT_QUESTION_TEXT_MAX)
          .describe(promptText('core/tools-questions.ask-user-questions-question')),
        multiSelect: z
          .boolean()
          .optional()
          .describe(promptText('core/tools-questions.ask-user-questions-multi-select')),
        options: z
          .array(
            z.object({
              label: z.string().trim().min(1).max(BOT_QUESTION_OPTION_LABEL_MAX),
              description: z
                .string()
                .max(BOT_QUESTION_OPTION_DESCRIPTION_MAX)
                .optional()
                .describe(promptText('core/tools-questions.option-description')),
            }),
          )
          .min(BOT_QUESTION_OPTIONS_MIN)
          .max(BOT_QUESTION_OPTIONS_MAX)
          .describe(promptText('core/tools-questions.options')),
      }),
    )
    .min(1)
    .max(BOT_QUESTIONS_MAX),
});

/**
 * Questions for the person (Claude Code's `AskUserQuestion`): `ask_user` puts
 * them on a card of their own in the chat and ends the turn, and the answers
 * open the next one. A card of questions is not an approval: nothing runs on
 * it, it is answered or dismissed, and the bot has one card up at a time of
 * either kind. Offered only on a turn a person is waiting on.
 */
@Injectable()
export class BotQuestionToolsFactory implements BotToolArea {
  /** Where Settings → Permissions lists these tools. */
  readonly group = 'self' as const;

  constructor(
    @Inject(BOT_QUESTION_REPOSITORY) private readonly questions: BotQuestionRepositoryPort,
    @Inject(BOT_STREAM) private readonly stream: BotStreamPort,
  ) {}

  definitions(): readonly BotToolDefinition[] {
    return [
      defineBotTool({
        name: 'ask_user',
        scope: 'bots:write',
        attendedOnly: true,
        description: promptText('core/tools-questions.ask-user', {
          questionsMax: String(BOT_QUESTIONS_MAX),
          questionOptionsMin: String(BOT_QUESTION_OPTIONS_MIN),
          questionOptionsMax: String(BOT_QUESTION_OPTIONS_MAX),
        }),
        input: askUserInput,
        run: async (input, context) => {
          const questions = botQuestionsSchema.parse(input.questions);
          const card = BotQuestionEntity.ask({
            organizationId: context.organizationId,
            botId: context.botId,
            turnId: context.turnId,
            questions,
            summary: questionsSummary(questions),
          });
          const stored = await this.questions.insertPending(card);
          if (stored !== 'inserted') {
            return notDone(waitingForAnswer(stored.waiting), CARD_WAITING);
          }
          await this.stream.publish(context.botId, {
            type: 'question',
            questionId: card.id,
            status: 'pending',
          });
          return askedQuestions(questions.length);
        },
      }),
    ];
  }
}
