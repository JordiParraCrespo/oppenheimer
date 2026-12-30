import { botListPageMetaSchema } from '@oppenheimer/api-contracts/bots-chat';
import { createZodDto } from 'nestjs-zod';

/** Where one page of a bot's approvals or follow-ups stands in the walk. */
export class BotListPageMetaDto extends createZodDto(botListPageMetaSchema) {}
