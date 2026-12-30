import {
  inboxMarkPageResponseSchema,
  inboxMarkResponseSchema,
} from '@oppenheimer/api-contracts/inbox';
import { createZodDto } from 'nestjs-zod';

/** What the person did to one occurrence of an Inbox item. */
export class InboxMarkResponseDto extends createZodDto(inboxMarkResponseSchema) {}

/** One page of a person’s marks, the newest changed first. */
export class InboxMarkPageResponseDto extends createZodDto(inboxMarkPageResponseSchema) {}
