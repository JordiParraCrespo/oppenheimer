import { testId } from '../../../../__tests__/ids.spec-support';
import { browserSummary } from '../application/hosts/bot-browser.policy';
import { computerSummary } from '../application/hosts/bot-computer.policy';
import { hostSettingsSummary } from '../application/hosts/bot-host-settings.policy';
import { terminalTypeSummary } from '../application/sessions/bot-terminal.policy';

/**
 * A card's line keeps the first 200 characters of what the bot wrote and says
 * the rest was cut. What breaks this: a page of text filling the card that
 * asks for a yes, or a cut nobody can see.
 */
const long = 'w'.repeat(201);
const shown = `${'w'.repeat(200)}… (cut)`;

describe('what a card shows of a long text', () => {
  it.each([
    ['an address to open', browserSummary({ action: 'open', url: long }, 'build-02')],
    ['a text for a page', browserSummary({ action: 'type', text: long }, 'build-02')],
    ['a text for a screen', computerSummary({ action: 'type', text: long }, 'build-02')],
    [
      'what a step commits to',
      computerSummary({ action: 'click', x: 1, y: 2, commits: long }, 'build-02'),
    ],
    ['commands to allow', hostSettingsSummary({ exec_allow: [long] }, 'build-02')],
    ['a text for a terminal', terminalTypeSummary(testId('session-1'), long)],
  ])('cuts %s at 200 characters and says so', (_what, line) => {
    expect(line).toContain(shown);
    expect(line).not.toContain(long);
  });

  it('cuts the label, each detail and the confirmation of a form it submits', () => {
    const line = browserSummary(
      { action: 'submit', ref: 'e1', snapshot: 's1', label: long, details: [long], confirm: long },
      'build-02',
    );
    expect(line.split(shown)).toHaveLength(4);
    expect(line).not.toContain(long);
  });

  it('names no command when none is allowed', () => {
    expect(hostSettingsSummary({ browser: 'on', exec_allow: [] }, 'build-02')).toBe(
      'On build-02: turn the browser for bots on',
    );
  });
});
