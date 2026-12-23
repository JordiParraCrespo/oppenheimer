import type { AssistantMessage, ModelEvent } from '@oppenheimer/agents-sdk';
import type { ModelGateway } from './agent';

const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };

/**
 * A model that is a few lines of code, so the example runs with no account:
 * it reads the cart, then says what it read. A real gateway answers the same
 * events from the host's own backend.
 */
export const demoGateway: ModelGateway = async function* (request, signal) {
  const last = request.messages.at(-1);
  const read = last?.role === 'tool' ? last.content.find((part) => part.type === 'text') : null;
  const message: AssistantMessage = {
    role: 'assistant',
    content: read
      ? [{ type: 'text', text: `In your cart: ${read.text}.` }]
      : [{ type: 'tool_call', id: 'read-1', name: 'read_cart', input: {} }],
  };
  for (const part of message.content) {
    if (part.type !== 'text') continue;
    for (const word of part.text.split(/(?<= )/)) {
      if (signal.aborted) break;
      yield { type: 'text.delta', text: word } satisfies ModelEvent;
    }
  }
  yield { type: 'done', reason: read ? 'end_turn' : 'tool_use', message, usage };
};
