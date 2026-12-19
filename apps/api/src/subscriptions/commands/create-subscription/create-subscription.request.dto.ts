import { createSubscriptionSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class CreateSubscriptionRequest extends createZodDto(createSubscriptionSchema) {}
