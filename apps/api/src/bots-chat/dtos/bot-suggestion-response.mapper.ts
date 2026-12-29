import { Injectable } from '@nestjs/common';
import { BotSuggestionResponseDto } from './bot-suggestion.response.dto';

@Injectable()
export class BotSuggestionResponseMapper {
  /** The guess at the person's next message, or null under its key when there is none to offer. */
  toResponse(suggestion: string | null): BotSuggestionResponseDto {
    const dto = new BotSuggestionResponseDto();
    dto.suggestion = suggestion;
    return dto;
  }
}
