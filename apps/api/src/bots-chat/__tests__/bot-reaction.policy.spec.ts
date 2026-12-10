import { BOT_THEMED_REACTIONS } from '@oppenheimer/shared';
import { reactToolDescription } from '../domain/bot-reaction.policy';

/**
 * The `react` tool offers every themed reaction by name. What breaks this: a
 * theme added to `BOT_THEMED_REACTIONS` that the model is never told about,
 * or the description sent with its `{{themed}}` slot unfilled. Whether the
 * model picks them is the bot-react eval (force, chefs-kiss, suit-up).
 */
describe('reactToolDescription', () => {
  it('names each theme with all of its emoji', () => {
    const description = reactToolDescription();
    for (const [theme, emoji] of Object.entries(BOT_THEMED_REACTIONS)) {
      expect(description).toContain(`${theme} ${emoji.join(' ')}`);
    }
    expect(description).not.toContain('{{');
  });
});
