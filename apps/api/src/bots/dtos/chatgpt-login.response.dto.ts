import {
  chatgptLoginResponseSchema,
  chatgptLoginStatusResponseSchema,
} from '@oppenheimer/api-contracts/bots';
import { createZodDto } from 'nestjs-zod';

/** A ChatGPT sign-in, started: the code the person types, where, and the handle to poll with. */
export class ChatgptLoginResponseDto extends createZodDto(chatgptLoginResponseSchema) {}

/** One poll of a ChatGPT sign-in: still waiting for the person, or stored for the workspace. */
export class ChatgptLoginStatusResponseDto extends createZodDto(chatgptLoginStatusResponseSchema) {}
