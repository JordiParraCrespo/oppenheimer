import type {
  SDKAPIRetryMessage,
  SDKAssistantMessage,
  SDKPartialAssistantMessage,
  SDKRateLimitEvent,
  SDKRateLimitInfo,
  SDKResultError,
  SDKResultSuccess,
  SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk';
import type {
  BetaTextBlock,
  BetaToolUseBlock,
} from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type { ToolResultBlockParam } from '@anthropic-ai/sdk/resources/messages';
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';

/**
 * The Agent SDK's messages, whole: a spec names what its case is about, and
 * the rest says nothing (no tokens, no cost, no model).
 */

const envelope = {
  uuid: '00000000-0000-4000-8000-000000000001',
  session_id: 'claude-session-1',
} as const;

type Usage = SDKResultSuccess['usage'];

const usageOf = (tokens: Partial<Usage>): Usage => ({
  cache_creation: { ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 0 },
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
  fallback_credit: null,
  inference_geo: '',
  input_tokens: 0,
  iterations: [],
  output_tokens: 0,
  output_tokens_details: { thinking_tokens: 0 },
  server_tool_use: { web_fetch_requests: 0, web_search_requests: 0 },
  service_tier: 'standard',
  speed: 'standard',
  ...tokens,
});

export const delta = (text: string, parent: string | null = null): SDKPartialAssistantMessage => ({
  type: 'stream_event',
  parent_tool_use_id: parent,
  event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } },
  ...envelope,
});

type AnswerBlock = Omit<BetaTextBlock, 'citations'> | BetaToolUseBlock;

/** `usage`: what this one answer was sent; left out, it says no tokens. */
export const assistant = (
  content: AnswerBlock[],
  {
    usage = {},
    ...extra
  }: Partial<Pick<SDKAssistantMessage, 'error' | 'parent_tool_use_id'>> & {
    usage?: Partial<Usage>;
  } = {},
): SDKAssistantMessage => ({
  type: 'assistant',
  parent_tool_use_id: null,
  message: {
    id: 'msg_1',
    type: 'message',
    role: 'assistant',
    model: 'model-placeholder',
    container: null,
    content: content.map((block) =>
      block.type === 'text' ? { ...block, citations: null } : block,
    ),
    context_management: null,
    diagnostics: null,
    stop_details: null,
    stop_reason: null,
    stop_sequence: null,
    usage: usageOf(usage),
  },
  ...envelope,
  ...extra,
});

export const toolResults = (content: ToolResultBlockParam[]): SDKUserMessage => ({
  type: 'user',
  parent_tool_use_id: null,
  message: { role: 'user', content },
  ...envelope,
});

/** An MCP server's answer to a call as the block Claude Code hands the model for it. */
export function mcpToolResult(toolUseId: string, answered: unknown): ToolResultBlockParam {
  const { content, isError } = CallToolResultSchema.parse(answered);
  return {
    type: 'tool_result',
    tool_use_id: toolUseId,
    is_error: isError,
    content: content.map((block) => {
      if (block.type === 'text') return { type: 'text', text: block.text };
      if (block.type === 'image' && block.mimeType === 'image/jpeg') {
        return {
          type: 'image',
          source: { type: 'base64', media_type: block.mimeType, data: block.data },
        };
      }
      throw new Error(`No spec answers a call with ${block.type}`);
    }),
  };
}

const ran = {
  type: 'result',
  duration_ms: 0,
  duration_api_ms: 0,
  num_turns: 1,
  stop_reason: null,
  total_cost_usd: 0,
  modelUsage: {},
  permission_denials: [],
  ...envelope,
} satisfies Partial<SDKResultSuccess>;

const runUsage = {
  input_tokens: 10,
  output_tokens: 5,
  cache_read_input_tokens: 3,
  cache_creation_input_tokens: 2,
};

export const success = (overrides: Partial<SDKResultSuccess> = {}): SDKResultSuccess => ({
  ...ran,
  subtype: 'success',
  is_error: false,
  result: 'ok',
  usage: usageOf(runUsage),
  ...overrides,
});

export const failedRun = (subtype: SDKResultError['subtype']): SDKResultError => ({
  ...ran,
  subtype,
  is_error: true,
  errors: [],
  usage: usageOf(runUsage),
});

export const apiRetry = (
  refusal: Pick<SDKAPIRetryMessage, 'error' | 'error_status' | 'retry_delay_ms'>,
): SDKAPIRetryMessage => ({
  type: 'system',
  subtype: 'api_retry',
  attempt: 1,
  max_retries: 1,
  ...envelope,
  ...refusal,
});

export const rateLimitEvent = (info: SDKRateLimitInfo): SDKRateLimitEvent => ({
  type: 'rate_limit_event',
  rate_limit_info: info,
  ...envelope,
});
