import { setSessionMuteSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class SetSessionMuteRequest extends createZodDto(setSessionMuteSchema) {}
