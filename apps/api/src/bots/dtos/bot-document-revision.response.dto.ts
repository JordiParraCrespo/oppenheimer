import {
  botDocumentRevisionPageMetaSchema,
  botDocumentRevisionPageResponseSchema,
  botDocumentRevisionResponseSchema,
} from '@oppenheimer/api-contracts/bots';
import { createZodDto } from 'nestjs-zod';

export class BotDocumentRevisionResponseDto extends createZodDto(
  botDocumentRevisionResponseSchema,
) {}

export class BotDocumentRevisionPageMetaDto extends createZodDto(
  botDocumentRevisionPageMetaSchema,
) {}

export class BotDocumentRevisionPageResponseDto extends createZodDto(
  botDocumentRevisionPageResponseSchema,
) {}
