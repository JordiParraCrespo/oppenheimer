import type { BotTurnRequest } from '../bot-engine';
import { OpenAiBotEngine, type ResponsesEndpoint } from './openai-bot-engine';

/** The Gemini API's OpenAI-compatible endpoint, which serves Chat Completions on a Gemini API key. */
const GEMINI_OPENAI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/';

/**
 * Provider `gemini`: the OpenAI engine pointed at the Gemini API's
 * OpenAI-compatible endpoint on the workspace's Gemini API key (one made in
 * Google AI Studio; a Google AI Pro or Ultra plan's monthly API credits pay
 * for a paid one). The endpoint serves Chat Completions, not the Responses
 * API, so the engine runs in that mode; `reasoning.effort` goes out as
 * `reasoning_effort`, which Google maps onto the model's thinking level.
 */
export class GeminiBotEngine extends OpenAiBotEngine {
  protected override endpoint(request: BotTurnRequest): ResponsesEndpoint | string {
    return {
      baseUrl: request.baseUrl ?? GEMINI_OPENAI_URL,
      modelSettings: {},
      chatCompletions: true,
      thoughtSignatures: true,
    };
  }
}
