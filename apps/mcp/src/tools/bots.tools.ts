import { BOT_MESSAGE_MAX, BOTS_QUERY_MAX, PAGINATION } from '@oppenheimer/shared';
import { Duration, Time } from '@oppenheimer/shared/time';
import { z } from 'zod';
import type { OppenheimerClient } from '../client';
import { MAX_WAIT_SECONDS } from './sessions.tools';
import { defineTool } from './tool';

interface TurnView {
  id: string;
  status: 'queued' | 'running' | 'completed' | 'cancelled' | 'failed';
  error: string | null;
}

interface ConversationView {
  messages: { turnId: string | null; role: string; content: string }[];
  turns: TurnView[];
}

interface ApprovalView {
  turnId: string;
  summary: string;
  status: string;
}

/**
 * Poll a bot's turn until it is over, raised an approval only the person can
 * decide, or `seconds` pass. Answers the turn's own replies.
 */
export async function waitForTurn(
  client: OppenheimerClient,
  botId: string,
  turnId: string,
  seconds: number,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
) {
  const deadline = Time.now().add(Duration.seconds(seconds));
  for (;;) {
    const [conversation, approvals] = await Promise.all([
      client.get<ConversationView>(`/bots/${botId}/conversation`),
      // A bot holds one pending card at most, so the first page is all of them.
      client.get<{ data: ApprovalView[] }>(`/bots/${botId}/approvals?status=pending`),
    ]);
    const turn = conversation.turns.find((candidate) => candidate.id === turnId);
    const replies = conversation.messages
      .filter((message) => message.turnId === turnId && message.role === 'assistant')
      .map((message) => message.content)
      .filter((content) => content.trim() !== '');
    const waitingOnApproval = approvals.data
      .filter((approval) => approval.turnId === turnId && approval.status === 'pending')
      .map((approval) => approval.summary);
    const over = turn ? ['completed', 'failed', 'cancelled'].includes(turn.status) : false;
    if (
      over ||
      waitingOnApproval.length > 0 ||
      Time.now().add(Duration.seconds(2)).isAfter(deadline)
    ) {
      return {
        status: turn?.status ?? 'queued',
        error: turn?.error ?? null,
        replies,
        waitingOnApproval,
        done: over,
      };
    }
    await sleep(2_000);
  }
}

/** `list_bots`'s arguments as `GET /bots` reads them. */
export function listBotsQuery(args: { query?: string; page?: number; limit?: number }) {
  return {
    q: args.query?.trim() || undefined,
    page: args.page,
    limit: args.limit ?? 50,
  };
}

export const botTools = [
  defineTool({
    name: 'list_bots',
    title: 'List bots',
    description:
      'List the person’s bots (the console’s Employees) a page at a time, in the Employees order: each one’s id, name, job description and model in `data`; `meta.total` is how many match in all and `meta.totalPages` how many pages they fill. Pass `page` for the next one, or `query` (part of a name) to find one bot rather than reading every page. A bot is a worker with its own memory and tools that can start sessions on hosts itself.',
    requiredScopes: ['bots:read'],
    inputSchema: z.object({
      query: z
        .string()
        .max(BOTS_QUERY_MAX)
        .optional()
        .describe('Only bots whose name contains this'),
      page: z.number().int().min(1).optional().describe('1-based; the first without it'),
      limit: z
        .number()
        .int()
        .min(1)
        .max(PAGINATION.MAX_LIMIT)
        .optional()
        .describe(`Page size, max ${PAGINATION.MAX_LIMIT}`),
    }),
    annotations: { readOnlyHint: true, idempotentHint: true },
    handler: (args, { client }) => client.get('/bots', listBotsQuery(args)),
  }),

  defineTool({
    name: 'ask_bot',
    title: 'Ask a bot',
    description: `Send a bot a message in its conversation, as the person, and wait up to wait_seconds (max ${MAX_WAIT_SECONDS}) for its answer. Answers its replies; done is false while it is still working, and waitingOnApproval lists tool calls it wants that only the person can approve in the console.`,
    requiredScopes: ['bots:write'],
    inputSchema: z.object({
      bot_id: z.string().uuid().describe('The bot (from list_bots)'),
      message: z.string().trim().min(1).max(BOT_MESSAGE_MAX).describe('What to say'),
      wait_seconds: z.number().int().min(0).max(MAX_WAIT_SECONDS).default(120),
    }),
    handler: async ({ bot_id, message, wait_seconds }, { client }) => {
      const turn = await client.post<TurnView>(`/bots/${bot_id}/messages`, { content: message });
      return { turnId: turn.id, ...(await waitForTurn(client, bot_id, turn.id, wait_seconds)) };
    },
  }),
];
