import { z } from 'zod';

/**
 * Where an image of a conversation is: the byte offset of its line in the
 * transcript, its place among that line's images, and the subagent whose
 * transcript it is, absent for the session's own. A chat entry names an image
 * by the first two, as its `ref`.
 */
export const chatImageRefSchema = z.object({
  at: z.number().int().nonnegative(),
  index: z.number().int().nonnegative(),
  agentId: z.string().min(1).max(200).optional(),
});

export type ChatImageRef = z.infer<typeof chatImageRefSchema>;
