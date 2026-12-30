import { CHATGPT_LOGIN_STATUSES } from '@oppenheimer/shared';
import { instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** A ChatGPT sign-in, started: the code the person types, where, and the handle to poll with. */
export const chatgptLoginResponseSchema = z
  .object({
    flowId: z.string().meta({
      description: 'The sign-in, sealed: opaque to the console, handed back on every poll.',
    }),
    userCode: z.string().meta({ description: 'The code the person types on `verificationUrl`.' }),
    verificationUrl: z.string().meta({ description: "OpenAI's page where the code is typed." }),
    intervalSeconds: z
      .number()
      .meta({ description: 'How long to wait between polls, in seconds.' }),
    expiresAt: instantSchema.meta({ description: 'When the code stops working.' }),
  })
  .meta({ id: 'ChatgptLoginResponseDto' });

/** One poll of a ChatGPT sign-in: still waiting for the person, or stored for the workspace. */
export const chatgptLoginStatusResponseSchema = z
  .object({
    status: z.enum(CHATGPT_LOGIN_STATUSES),
  })
  .meta({ id: 'ChatgptLoginStatusResponseDto' });
