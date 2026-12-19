import { updateSubscriptionSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class UpdateSubscriptionRequest extends createZodDto(updateSubscriptionSchema) {}
