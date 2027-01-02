import { uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { listPageMetaSchema, pageSchema } from '../common/index.js';
import { botApprovalResponseSchema } from './bot-approval.response.schema.js';

/** An approval read across the workspace's bots: the card, and whose it is. */
export const workspaceBotApprovalResponseSchema = botApprovalResponseSchema
  .extend({
    botId: uuidSchema.meta({ description: 'The bot that asked.' }),
    botName: z.string().meta({ description: "The bot's name, as the console shows it." }),
    sessionId: uuidSchema.nullable().meta({
      description:
        'The session the call started, wrote to or answered when it ran on a yes, or may have when it `failed` unconfirmed; null before, and when it reached none.',
    }),
  })
  .meta({ id: 'WorkspaceBotApprovalResponseDto' });

/** One page of a workspace’s approvals in one status, newest first. */
export const workspaceBotApprovalPageResponseSchema = pageSchema(
  workspaceBotApprovalResponseSchema,
  listPageMetaSchema,
).meta({ id: 'WorkspaceBotApprovalPageResponseDto' });
