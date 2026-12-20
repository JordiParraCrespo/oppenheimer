import { findBotFollowUpsSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindBotFollowUpsRequest extends createZodDto(findBotFollowUpsSchema) {}
