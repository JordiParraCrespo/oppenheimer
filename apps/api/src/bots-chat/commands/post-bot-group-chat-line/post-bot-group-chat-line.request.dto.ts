import { KeepsMarkup } from '@oppenheimer/backend-core';
import { postBotGroupChatLineSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

/** What a person writes to their bots: code and markup are words, never HTML. */
@KeepsMarkup()
export class PostBotGroupChatLineRequest extends createZodDto(postBotGroupChatLineSchema) {}
