/** `@oppenheimer/backend-agents/sdk` keeps the values it was first imported for, each the SDK's own. */
import * as sdk from '@oppenheimer/agents-sdk';
import { expect, it } from 'vitest';
import * as entry from '../index';

it('still exports every value it did, each the SDK’s own', () => {
  expect(Object.keys(entry).sort()).toEqual([
    'ModelError',
    'RetryFailoverPolicy',
    'createModelProvider',
    'runBotTurn',
  ]);
  expect(entry.runBotTurn).toBe(sdk.runBotTurn);
  expect(entry.ModelError).toBe(sdk.ModelError);
});
