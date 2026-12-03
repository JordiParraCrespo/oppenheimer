import { createBotGroupChatSchema } from '@oppenheimer/shared/schemas/bot-group-chat';
import type { z } from 'zod';

/** Rename's one field, held to the rule the API holds a room's name to. */
export const groupChatNameSchema = createBotGroupChatSchema.pick({ name: true });
export type GroupChatName = z.infer<typeof groupChatNameSchema>;

/** Edit members' one field: two to eight bots, each once, in answer order. */
export const groupChatMembersSchema = createBotGroupChatSchema.pick({ botIds: true });
export type GroupChatMembers = z.infer<typeof groupChatMembersSchema>;
