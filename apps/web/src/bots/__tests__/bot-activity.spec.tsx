import type { BotToolStep } from '@oppenheimer/frontend-consumer';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BotActivity } from '../bot-transcript/bot-activity/bot-activity';
import { ToolCallsShownContext } from '../hooks/use-tool-calls-shown';

/**
 * A run of tool calls with the chat's tool calls hidden. What breaks this:
 * the hidden trace still drawn, or a visual the bot drew going with it. The
 * sessions the calls reached are `bot-turn-sessions.spec.tsx`'s.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { resolvedLanguage: 'en' } }),
}));

afterEach(cleanup);

const step = (callId: string, overrides: Partial<BotToolStep> = {}): BotToolStep => ({
  callId,
  name: 'sessions_start',
  input: {},
  output: 'The agent is on it.',
  isError: false,
  sessionId: null,
  subagents: null,
  allowedBy: null,
  mailDraft: null,
  visual: null,
  rateLimit: null,
  outcome: null,
  ...overrides,
});

describe('BotActivity with tool calls hidden', () => {
  it('drops the trace', () => {
    const { container } = render(
      <ToolCallsShownContext value={false}>
        <BotActivity steps={[step('a', { sessionId: 's-1' })]} />
      </ToolCallsShownContext>,
    );
    expect(container.innerHTML).toBe('');
  });

  it('draws nothing for calls that made nothing to keep', () => {
    const { container } = render(
      <ToolCallsShownContext value={false}>
        <BotActivity steps={[step('a', { name: 'list_hosts' })]} />
      </ToolCallsShownContext>,
    );
    expect(container.innerHTML).toBe('');
  });

  it('keeps a visual the bot drew, its card in place of the hidden trace', () => {
    render(
      <ToolCallsShownContext value={false}>
        <BotActivity
          steps={[
            step('a', {
              name: 'show_visual',
              visual: {
                title: 'Deploys this week',
                blocks: [{ type: 'markdown', text: 'All green.' }],
              },
            }),
          ]}
        />
      </ToolCallsShownContext>,
    );
    expect(screen.getByText('Deploys this week')).toBeTruthy();
    expect(screen.getByText('All green.')).toBeTruthy();
  });
});
