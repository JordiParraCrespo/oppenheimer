import type { BotToolStep } from '@oppenheimer/frontend-consumer';
import { sessionEntity } from '@oppenheimer/frontend-consumer/testing';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BotActivity } from '../bot-transcript/bot-activity/bot-activity';
import { SessionBesideContext } from '../hooks/use-session-beside';
import { ToolCallsShownContext } from '../hooks/use-tool-calls-shown';

/**
 * A run of tool calls with the chat's tool calls hidden. What breaks this:
 * the hidden trace still drawn, or hiding it taking the way into a session
 * a call started with it, so the reader has to show every call again to
 * reach that session, or a visual the bot drew going with the trace.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { resolvedLanguage: 'en' } }),
}));

const { useSession } = vi.hoisted(() => ({ useSession: vi.fn() }));
vi.mock('@oppenheimer/frontend-consumer/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@oppenheimer/frontend-consumer/react')>()),
  useSession,
}));

beforeEach(() => {
  useSession.mockReturnValue({ data: undefined });
});
afterEach(cleanup);

const SESSION = '0b6c3f0e-5a7d-4c1e-9f2a-1d2e3f4a5b6c';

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
  it('drops the trace and keeps Open session for the session a call started', () => {
    render(
      <ToolCallsShownContext value={false}>
        <BotActivity
          steps={[
            step('a', { sessionId: SESSION }),
            step('b', { name: 'get_session', sessionId: SESSION }),
          ]}
        />
      </ToolCallsShownContext>,
    );
    expect(screen.queryByRole('list')).toBeNull();
    const [link, ...more] = screen.getAllByRole('link', { name: /bots\.chat\.openSession/ });
    expect(more).toHaveLength(0);
    expect(link?.getAttribute('href')).toBe(`/sessions/${SESSION}`);
  });

  // What breaks this: a press that leaves the chat for the session's page when
  // the session can stand beside it, or a Cmd-press that no longer opens a tab.
  it('names the session and opens it beside the chat, a modified press left to the browser', () => {
    useSession.mockReturnValue({ data: sessionEntity({ id: SESSION, name: 'Add the invoice' }) });
    const open = vi.fn();
    render(
      <SessionBesideContext value={open}>
        <ToolCallsShownContext value={false}>
          <BotActivity steps={[step('a', { sessionId: SESSION })]} />
        </ToolCallsShownContext>
      </SessionBesideContext>,
    );
    const link = screen.getByRole('link', { name: /Add the invoice/ });
    expect(link.textContent).toContain('sessions.session.state.working');
    expect(fireEvent.click(link, { metaKey: true })).toBe(true);
    expect(open).not.toHaveBeenCalled();
    expect(fireEvent.click(link)).toBe(false);
    expect(open).toHaveBeenCalledWith(SESSION);
  });

  it('folds several sessions into one count that opens to each', () => {
    render(
      <ToolCallsShownContext value={false}>
        <BotActivity steps={[step('a', { sessionId: 's-1' }), step('b', { sessionId: 's-2' })]} />
      </ToolCallsShownContext>,
    );
    expect(screen.queryByRole('link')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /bots\.chat\.sessionLine/ }));
    expect(screen.getAllByRole('link')).toHaveLength(2);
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
