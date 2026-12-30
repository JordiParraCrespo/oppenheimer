import { workMilestonesQuerySchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindWorkMilestonesRequest extends createZodDto(workMilestonesQuerySchema) {}
