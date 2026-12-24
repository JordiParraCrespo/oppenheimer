import { describe, expect, it } from 'vitest';
import { slackState } from '../screens/bot-gateways/bot-slack-panel/lib/slack-state';

// What breaks this: an app whose token Slack refused still reading as answering, since its owner is linked.
describe('slackState', () => {
  it('says a refused token before anything else, then whether you are linked', () => {
    expect(slackState({ needsToken: true, ownerLinked: true }).word).toBe('revoked');
    expect(slackState({ needsToken: false, ownerLinked: true }).word).toBe('answering');
    expect(slackState({ needsToken: false, ownerLinked: false }).word).toBe('notLinked');
  });
});
