import type { ChatTurnBlock } from '@oppenheimer/frontend-consumer';
import {
  botMessage,
  botStep,
  botTurn,
  sessionEntity,
  sessionEvent,
} from '@oppenheimer/frontend-consumer/testing';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { kernelResolving } from '../../__tests__/support/kernel';
import { BotTurn } from '../bot-transcript/bot-turn';
import { SessionBesideContext } from '../hooks/use-session-beside';
import { ToolCallsShownContext } from '../hooks/use-tool-calls-shown';

/**
 * The sessions a bot exchanges something with, named over what it says of
 * them. What breaks this: words about a session with nothing saying which in
 * either of the chat's views, the way into a session going with the hidden
 * tool calls, or a call's line showing a session's id where it has a name.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { resolvedLanguage: 'en' } }),
}));

const SESSION = '0b6c3f0e-5a7d-4c1e-9f2a-1d2e3f4a5b6c';

/** What the API answers for a session: the one it has, or a refusal. */
const findById = vi.fn(async (id: string) => {
  if (id !== SESSION) throw new Error('no such session');
  return sessionEntity({ id, name: 'Add the invoice' });
});
const app = kernelResolving((token) =>
  token === 'SessionsService' ? { findById } : { capture: () => undefined },
);
afterEach(cleanup);

const sent = (sessionId: string, callId = 'c1') =>
  botStep({
    callId,
    name: 'send_to_session',
    input: { text: 'Go on', session_id: sessionId },
    output: 'Sent.',
    sessionId,
  });
const activity = (...steps: ReturnType<typeof botStep>[]) =>
  botMessage({ id: 'a1', turnId: 't1', role: 'activity', steps });
const words = botMessage({ id: 'm1', turnId: 't1', role: 'assistant', content: 'It is on it.' });

function draw(
  fields: Partial<ChatTurnBlock>,
  {
    shown = false,
    live,
    open = null,
  }: { shown?: boolean; live?: string; open?: ((id: string) => void) | null } = {},
) {
  const block: ChatTurnBlock = {
    key: 't1',
    turnId: 't1',
    turn: botTurn({ id: 't1' }),
    asked: [],
    answer: [],
    ...fields,
  };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const turn = (answer: ChatTurnBlock['answer'], words?: string) => (
    <QueryClientProvider client={queryClient}>
      <OppenheimerProvider app={app}>
        <SessionBesideContext value={open}>
          <ToolCallsShownContext value={shown}>
            <BotTurn
              block={{ ...block, answer }}
              live={words}
              current
              subagents={{}}
              images={() => null}
              homeHostLink={<a href="/home-host" />}
            />
          </ToolCallsShownContext>
        </SessionBesideContext>
      </OppenheimerProvider>
    </QueryClientProvider>
  );
  const view = render(turn(block.answer, live));
  /** The streamed words stored: the same turn, read again. */
  const store = (answer: ChatTurnBlock['answer']) => view.rerender(turn(answer));
  return { ...view, store };
}

const lineOf = (container: HTMLElement) => container.querySelector('[data-slot="session-line"]');
const comesBefore = (first: Node | null, second: Node) =>
  Boolean(first && first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

describe('the sessions of a turn', () => {
  it.each([true, false])(
    'names the session the bot wrote to over its next words (tool calls shown: %s)',
    async (shown) => {
      const { container } = draw({ answer: [activity(sent(SESSION)), words] }, { shown });
      await screen.findByRole('link', { name: /Add the invoice/ });
      const line = lineOf(container);
      expect(line?.textContent).toContain('Add the invoice');
      expect(line?.textContent).toContain('sessions.session.state.working');
      expect(comesBefore(line, screen.getByText('It is on it.'))).toBe(true);
    },
  );

  it('names the session that woke the bot over its words beside the shown wake', () => {
    const asked = [
      botMessage({
        id: 'e1',
        turnId: 't1',
        role: 'event',
        event: sessionEvent({ sessionId: 's-gone', sessionName: 'Nightly run' }),
      }),
    ];
    const { container } = draw({ asked, answer: [words] }, { shown: true });
    expect(lineOf(container)?.textContent).toContain('Nightly run');
  });

  it('names a session that woke the bot as soon as its words stream in, and not before', () => {
    const about = [{ sessionId: SESSION, name: 'Add the invoice' }];
    expect(lineOf(draw({ about }).container)).toBeNull();
    cleanup();
    expect(lineOf(draw({ about }, { live: 'It is done' }).container)).not.toBeNull();
  });

  it('names it over the words streaming in, and at the end when none came', async () => {
    const answer = [activity(sent(SESSION))];
    const { container } = draw({ answer }, { live: 'Asking it' });
    expect(comesBefore(lineOf(container), screen.getByText(/Asking it/))).toBe(true);
    cleanup();
    draw({ answer });
    expect(await screen.findByRole('link', { name: /Add the invoice/ })).toBeTruthy();
  });

  // What breaks this: a press that leaves the chat for the session's page when
  // the session can stand beside it, or a Cmd-press that no longer opens a tab.
  it('opens the session beside the chat, a modified press left to the browser', async () => {
    const open = vi.fn();
    draw({ answer: [activity(sent(SESSION)), words] }, { open });
    const link = await screen.findByRole('link', { name: /Add the invoice/ });
    expect(link.getAttribute('href')).toBe(`/sessions/${SESSION}`);
    expect(fireEvent.click(link, { metaKey: true })).toBe(true);
    expect(open).not.toHaveBeenCalled();
    expect(fireEvent.click(link)).toBe(false);
    expect(open).toHaveBeenCalledWith(SESSION);
  });

  it('folds several sessions into one count that opens to each', () => {
    draw({ answer: [activity(sent('s-1'), sent('s-2', 'c2')), words] });
    expect(screen.queryByRole('link')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /bots\.chat\.sessionLine/ }));
    expect(screen.getAllByRole('link')).toHaveLength(2);
  });

  // What breaks this: a list opened while the bot wrote, folded shut as its words were stored.
  it('keeps the count open when the words streaming under it are stored', () => {
    const answer = [activity(sent('s-1'), sent('s-2', 'c2'))];
    const { store } = draw({ answer }, { live: 'Asked bo' });
    fireEvent.click(screen.getByRole('button', { name: /bots\.chat\.sessionLine/ }));
    store([...answer, words]);
    expect(screen.getByText('It is on it.')).toBeTruthy();
    expect(screen.getAllByRole('link')).toHaveLength(2);
  });

  it('says a session a call was given by its id until it is read, by its name after, and by its id when it cannot be', async () => {
    const read = (callId: string, session_id: string) =>
      botStep({ callId, name: 'get_session', input: { session_id }, output: 'ok' });
    const { container } = draw({ answer: [activity(read('c1', SESSION))] }, { shown: true });
    expect(container.textContent).toContain(SESSION);
    await screen.findByText('Add the invoice');
    expect(container.textContent).not.toContain(SESSION);
    cleanup();
    findById.mockClear();
    draw({ answer: [activity(read('c1', 's-gone'))] }, { shown: true });
    await waitFor(() => expect(findById.mock.settledResults[0]?.type).toBe('rejected'));
    expect(screen.getByText('s-gone')).toBeTruthy();
  });

  // What breaks this: a bot told "the person has a button that opens it" when its line has none.
  it('keeps Open session on the line of a call that points at a session', async () => {
    const shown = botStep({
      name: 'show_session',
      input: { session_id: SESSION },
      output: 'ok',
      sessionId: SESSION,
    });
    draw({ answer: [activity(shown)] }, { shown: true });
    await screen.findByRole('link', { name: /Add the invoice/ });
    const button = screen.getByRole('link', { name: 'bots.chat.openSession' });
    expect(button.getAttribute('href')).toBe(`/sessions/${SESSION}`);
  });

  // What breaks this: another system's id asked of our API as if it were a session.
  it('reads no session for a connected app’s own session_id', () => {
    findById.mockClear();
    const call = botStep({
      name: 'mcp__browser__open',
      input: { session_id: 'theirs-1' },
      output: 'ok',
    });
    draw({ answer: [activity(call)] }, { shown: true });
    expect(findById).not.toHaveBeenCalled();
  });
});
