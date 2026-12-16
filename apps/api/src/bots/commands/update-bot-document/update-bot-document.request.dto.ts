import { KeepsMarkup } from '@oppenheimer/backend-core';
import { updateBotDocumentSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

/**
 * A bot's document is text for its model, and Markdown with placeholders
 * (`files/reports/<week>.json`) in it: kept as typed. Stripping tags here
 * changed the bot's instructions, and on its host, without a word.
 */
@KeepsMarkup()
export class UpdateBotDocumentRequest extends createZodDto(updateBotDocumentSchema) {}
