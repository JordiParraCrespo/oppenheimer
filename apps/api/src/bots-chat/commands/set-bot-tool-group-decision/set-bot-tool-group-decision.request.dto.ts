import { setBotToolDecisionSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class SetBotToolGroupDecisionRequest extends createZodDto(setBotToolDecisionSchema) {}
