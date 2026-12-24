/**
 * Code written against this package before the engine moved keeps working:
 * every value it exported is here, and is the SDK's own. A second copy would
 * break `error instanceof ModelError` between a caller here and one there.
 */
import * as sdk from '@oppenheimer/agents-sdk';
import { expect, it } from 'vitest';
import * as engine from '../index';

it('still exports every value it did, each the SDK’s own', () => {
  expect(Object.keys(engine).sort()).toEqual([
    'AnthropicMessagesProvider',
    'DEFAULT_RETRY_LIMITS',
    'HttpSseTransport',
    'MODEL_PROVIDER_IDS',
    'ModelError',
    'OpenAiChatCompletionsProvider',
    'OpenAiResponsesProvider',
    'RetryFailoverPolicy',
    'createModelProvider',
    'decide',
    'runTurn',
  ]);
  expect(sdk).toMatchObject({ ...engine });
  expect(engine.ModelError).toBe(sdk.ModelError);
});
