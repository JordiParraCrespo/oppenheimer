import {
  type BotEngineEvent,
  type BotEngineTool,
  type ModelEvent,
  type ModelRequest,
  runBotTurn,
} from '@oppenheimer/agents-sdk';

/**
 * How the page reaches a model: whatever embeds it hands this in (its own
 * signed-in API, an extension's worker, a model on the device). The provider's
 * key stays behind it, so there is none in this code for a visitor to read.
 */
export type ModelGateway = (
  request: ModelRequest,
  signal: AbortSignal,
) => AsyncIterable<ModelEvent>;

/** A tool is the page's own code: it reads what this page already holds. */
function cartTool(cart: readonly string[]): BotEngineTool {
  return {
    name: 'read_cart',
    description: 'The items in the cart on this page.',
    inputSchema: { type: 'object', properties: {} },
    readOnly: true,
    run: async () => ({ content: cart.join(', ') || 'The cart is empty.' }),
  };
}

export function ask(
  gateway: ModelGateway,
  message: string,
  cart: readonly string[],
  signal: AbortSignal,
): AsyncIterable<BotEngineEvent> {
  return runBotTurn(
    {
      model: 'the-gateway-decides',
      systemPrompt: 'You help with the cart on this page.',
      history: [],
      message,
      maxSteps: 8,
    },
    {
      model: {
        id: 'page-gateway',
        wire: 'anthropic-messages',
        capabilities: () => ({
          transports: ['http'],
          images: false,
          effort: [],
          promptCache: 'none',
          contextWindow: null,
        }),
        stream: gateway,
      },
      tools: [cartTool(cart)],
    },
    signal,
  );
}
