import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import { BotQuestionEntity } from '../domain/questions/bot-question.entity';
import { BotPendingQuestionResponseDto, BotQuestionResponseDto } from './bot-question.response.dto';

@Injectable()
export class BotQuestionResponseMapper
  implements ResponseMapper<BotQuestionEntity, BotQuestionResponseDto>
{
  toResponse(entity: BotQuestionEntity): BotQuestionResponseDto {
    const dto = new BotQuestionResponseDto();
    dto.id = entity.id;
    dto.turnId = entity.turnId;
    dto.questions = entity.questions.map((question) => ({
      ...question,
      options: question.options.map((option) => ({ ...option })),
    }));
    dto.summary = entity.summary;
    dto.status = entity.status;
    dto.answers =
      entity.answers?.map((answer) => ({ picks: [...answer.picks], other: answer.other })) ?? null;
    dto.note = entity.note;
    dto.decidedAt = entity.decidedAt?.toISOString() ?? null;
    dto.createdAt = entity.createdAt.toISOString();
    return dto;
  }

  /** The card a bot waits on, or null under its key when none waits. */
  toPendingResponse(question: BotQuestionEntity | null): BotPendingQuestionResponseDto {
    const dto = new BotPendingQuestionResponseDto();
    dto.question = question ? this.toResponse(question) : null;
    return dto;
  }
}
