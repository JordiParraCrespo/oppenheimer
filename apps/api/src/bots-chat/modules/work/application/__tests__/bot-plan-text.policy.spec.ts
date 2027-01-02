import { testId } from '../../../../../__tests__/ids.spec-support';
import { BOT_SUBSCRIPTION_PURPOSE_MAX } from '../../domain/subscriptions/bot-subscription.policy';
import { toPlanWatchProps } from '../projects/bot-plan-text.policy';

const ASKER = {
  organizationId: testId('org-1'),
  botId: testId('bot-1'),
  turnId: 'turn-1',
  credentialScopes: null,
  timeZone: 'UTC',
} satisfies Parameters<typeof toPlanWatchProps>[0];

describe('toPlanWatchProps', () => {
  const purposeOf = (purpose: string | null) =>
    toPlanWatchProps(ASKER, { scope: 'project', id: 'project-1', taskEvents: [] }, purpose).purpose;

  // An emoji counts once in the tool's schema and twice in the entity's limit: one past the limit gets here.
  it('cuts a purpose before an emoji, not inside it, and keeps none as none', () => {
    const kept = 'x'.repeat(BOT_SUBSCRIPTION_PURPOSE_MAX - 1);
    expect(purposeOf(`${kept}😀`)).toBe(kept);
    expect(purposeOf(null)).toBeNull();
  });
});
