import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import {
  BOT_QUESTION_STATUSES,
  type BotQuestionAnswer,
  type BotQuestionStatus,
  botQuestionAnswerSchema,
  botQuestionsSchema,
  knownScopes,
} from '@oppenheimer/shared';
import { BotQuestionEntity } from '../domain/questions/bot-question.entity';
import { BotQuestionOrmEntity } from './bot-question.orm-entity';

/** The stored status, narrowed once; an unknown one reads as expired, never as waiting. */
function asStatus(raw: string): BotQuestionStatus {
  return BOT_QUESTION_STATUSES.find((known) => known === raw) ?? 'expired';
}

/** The stored answers, narrowed once; an answer that does not read as one is dropped. */
function asAnswers(raw: unknown): BotQuestionAnswer[] | null {
  if (!Array.isArray(raw)) return null;
  return raw.flatMap((answer) => {
    const parsed = botQuestionAnswerSchema.safeParse(answer);
    return parsed.success ? [parsed.data] : [];
  });
}

@Injectable()
export class BotQuestionMapper
  implements PersistenceMapper<BotQuestionEntity, BotQuestionOrmEntity>
{
  toPersistence(entity: BotQuestionEntity): BotQuestionOrmEntity {
    const record = new BotQuestionOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.botId = entity.botId;
    record.turnId = entity.turnId;
    record.questions = entity.questions.map((question) => ({
      ...question,
      options: question.options.map((option) => ({ ...option })),
    }));
    record.summary = entity.summary;
    record.status = entity.status;
    record.answers =
      entity.answers?.map((answer) => ({ picks: [...answer.picks], other: answer.other })) ?? null;
    record.note = entity.note;
    record.decidedByUserId = entity.decidedByUserId;
    record.decidedWithScopes = entity.decidedWithScopes ? [...entity.decidedWithScopes] : null;
    record.decidedAt = entity.decidedAt;
    return record;
  }

  toDomain(record: BotQuestionOrmEntity): BotQuestionEntity {
    const questions = botQuestionsSchema.safeParse(record.questions);
    return BotQuestionEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        botId: record.botId,
        turnId: record.turnId,
        questions: questions.success ? questions.data : [],
        summary: record.summary,
        status: asStatus(record.status),
        answers: asAnswers(record.answers),
        note: record.note,
        decidedByUserId: record.decidedByUserId,
        decidedWithScopes: record.decidedWithScopes ? knownScopes(record.decidedWithScopes) : null,
        decidedAt: record.decidedAt,
      },
    });
  }
}
