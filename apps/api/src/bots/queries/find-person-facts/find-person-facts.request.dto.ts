import { findPersonFactsSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindPersonFactsRequest extends createZodDto(findPersonFactsSchema) {}
