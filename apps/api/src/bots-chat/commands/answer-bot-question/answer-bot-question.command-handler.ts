import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import { BotsChatAnswersInvalidError } from '../../application/bots-chat-errors.factory';
import { BotQuestionDecisionResolver } from '../../application/questions/bot-question-decision.resolver';
import { AnswerBotQuestionCommand } from './answer-bot-question.command';

/**
 * The owner answers a bot's card of questions (`ask_user`): one answer per
 * question, each fitting the options it has (`BOTS_036` names what does not),
 * and the bot gets a turn that reads them.
 */
@CommandHandler(AnswerBotQuestionCommand)
export class AnswerBotQuestionCommandHandler
  implements ICommandHandler<AnswerBotQuestionCommand, string>
{
  constructor(
    private readonly decisions: BotQuestionDecisionResolver,
    private readonly clock: Clock,
  ) {}

  execute(command: AnswerBotQuestionCommand): Promise<string> {
    const { scope, botId, questionId, answers, deciderName, credentialScopes } = command;
    return this.decisions.decide(
      {
        scope,
        botId,
        questionId,
        name: deciderName,
        credentialScopes,
        correlationId: command.metadata.correlationId,
      },
      (question) => {
        const problem = question.answersProblem(answers);
        if (problem) throw new BotsChatAnswersInvalidError({ detail: problem });
        question.answer(scope.userId, this.clock.now().toDate(), answers, credentialScopes);
      },
    );
  }
}
