import { listRoutinesQuerySchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindRoutinesRequest extends createZodDto(listRoutinesQuerySchema) {}
