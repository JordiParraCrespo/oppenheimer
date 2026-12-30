import {
  SessionChat as Chat,
  type ChatFeedbackDraft,
  readAgentPicker,
  readPermissionPrompt,
} from '@oppenheimer/frontend-consumer';
import { permissionPromptOf } from '@oppenheimer/shared/sessions';
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResizeObserverStub } from '@/__tests__/support/resize-observer';
import { useChatState } from '../hooks/use-session-chat';
import { createFileHandOff } from '../lib/file-hand-off';
import { sessionDrafts } from '../lib/session-drafts';
import { createUnsentFiles } from '../lib/unsent-files';
import { SessionChat } from '../session-chat/session-chat';

/**
 * The chat view over a session's terminal: it draws the conversation the
 * host sends, and what the person writes in its composer is typed into the
 * same PTY the grid types into — the text, then Enter — with Stop
 * pressing the agent's own key while it works. Nothing else reaches the agent.
 */
// Whether this workspace has dictation; the recorder itself is the kit's to test.
let voiceAvailable = false;
// The host's end of a pasted file: resolves once its path is in the agent's prompt.
const pasteFile = vi.fn<(file: Blob) => Promise<void>>();
vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useVoiceDictation: () => ({ available: voiceAvailable, transcribe: vi.fn() }),
  usePasteSessionFile: () => ({ mutateAsync: pasteFile }),
}));

/** Waits out the pauses before the words and Enter, which only the fake clock can skip. */
const enterDelay = () => act(() => vi.runAllTimersAsync());

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, args?: Record<string, unknown>) =>
      args ? `${key}${JSON.stringify(args)}` : key,
    i18n: { language: 'en', resolvedLanguage: 'en' },
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  // jsdom lays nothing out, so it has no element scrolling to stub around.
  Element.prototype.scrollTo ??= () => {};
});

afterEach(() => {
  cleanup();
  // What a spec left in the composer of the session they share is kept for it.
  sessionDrafts.write('s1', '');
});

const entry = (value: unknown) => JSON.stringify(value);

describe('SessionChat', () => {
  it('draws what the host sends, and types the composer into the terminal', () => {
    vi.useFakeTimers();
    const chat = new Chat();
    const send = vi.fn();
    chat.connect(send);
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    expect(screen.getByText('sessions.chat.empty.title')).toBeTruthy();

    act(() =>
      chat.apply({
        reset: true,
        entries: [
          entry({
            type: 'user',
            uuid: 'u',
            message: { role: 'user', content: 'Fix the flaky test' },
          }),
          entry({
            type: 'assistant',
            uuid: 'a',
            message: { role: 'assistant', content: [{ type: 'text', text: 'Fixed **it**.' }] },
          }),
        ],
      }),
    );
    expect(screen.getByText('Fix the flaky test')).toBeTruthy();
    expect(screen.getByText('it')).toBeTruthy();

    const field = screen.getByPlaceholderText(
      'sessions.chat.composer.placeholder{"agent":"Claude Code"}',
    );
    fireEvent.change(field, { target: { value: 'Now ship it' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(send).toHaveBeenCalledWith('Now ship it');
    vi.runAllTimers();
    // Enter, with the card it sends (`SessionChat.connect`).
    expect(send.mock.lastCall?.[0]).toBe('\r');

    // Several lines go as one paste, so their newlines are not Enter.
    fireEvent.change(field, { target: { value: 'One\nTwo' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(send).toHaveBeenCalledWith('\u001b[200~One\nTwo\u001b[201~');
    vi.useRealTimers();
  });

  it('turns send into Stop while the agent works, and Stop presses Escape', () => {
    const chat = new Chat();
    const send = vi.fn();
    chat.apply({
      reset: true,
      entries: [entry({ type: 'user', uuid: 'u', message: { role: 'user', content: 'Go' } })],
    });
    chat.connect(send);
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'sessions.chat.composer.stop' }));
    expect(send).toHaveBeenCalledWith('\u001b');
  });

  it('keeps sending while the agent works when its source cannot stop the turn (a cloud session)', () => {
    vi.useFakeTimers();
    const chat = new Chat();
    const send = vi.fn();
    chat.apply({
      reset: true,
      entries: [entry({ type: 'user', uuid: 'u', message: { role: 'user', content: 'Go' } })],
    });
    chat.connect(send, undefined, { interruptible: false });
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    // Breaks if Stop is offered where nothing can stop the turn: a reply
    // typed mid-turn would be sent as Escape and lost.
    expect(screen.queryByRole('button', { name: 'sessions.chat.composer.stop' })).toBeNull();
    const field = screen.getByPlaceholderText(
      'sessions.chat.composer.placeholder{"agent":"Claude Code"}',
    );
    fireEvent.change(field, { target: { value: 'And tag it' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(send).toHaveBeenCalledWith('And tag it');
    vi.useRealTimers();
  });

  it('offers no composer to a watcher', () => {
    render(<SessionChat chat={new Chat()} agent="claude-code" readOnly />);
    expect(
      screen.queryByPlaceholderText('sessions.chat.composer.placeholder{"agent":"Claude Code"}'),
    ).toBeNull();
  });

  // The transcript has no output for a command until its result lands; the
  // terminal's screen has its last lines. Breaks if the screen's lines never
  // reach the running row, reach another command's, or outlive the result.
  it('shows what a running command last printed under it, off the screen, until its result lands', () => {
    const chat = new Chat();
    render(<SessionChat chat={chat} agent="claude-code" readOnly />);
    const bash = (command: string) => ({
      type: 'tool_use',
      id: 't1',
      name: 'Bash',
      input: { command },
    });
    act(() =>
      chat.apply({
        reset: true,
        entries: [
          entry({ type: 'user', uuid: 'u', message: { role: 'user', content: 'Build it' } }),
          entry({ type: 'assistant', uuid: 'a', message: { content: [bash('./build.sh')] } }),
        ],
      }),
    );
    const reading = (command: string) => ({
      verb: 'Doodling',
      detail: '21s',
      tail: { command, lines: ['step 20 of 40', 'step 21 of 40'] },
    });
    act(() => chat.setActivity(reading('./other.sh')));
    expect(screen.queryByText('step 21 of 40')).toBeNull();
    act(() => chat.setActivity(reading('./build.sh')));
    expect(screen.getByText('step 21 of 40')).toBeTruthy();

    act(() =>
      chat.apply({
        entries: [
          entry({
            type: 'user',
            uuid: 'r',
            message: {
              role: 'user',
              content: [{ type: 'tool_result', tool_use_id: 't1', content: 'built' }],
            },
          }),
        ],
      }),
    );
    expect(screen.queryByText('step 21 of 40')).toBeNull();
  });

  // Breaks if calls made together are counted as done while they still run,
  // such as a file "Wrote" while the agent asks whether it may write it.
  it('draws every call in flight as running, and none as done before its result lands', () => {
    const chat = new Chat();
    render(<SessionChat chat={chat} agent="opencode" readOnly />);
    const write = (id: string, file: string) => ({
      type: 'tool_use',
      id,
      name: 'Write',
      input: { file_path: file, content: 'x' },
    });
    act(() =>
      chat.apply({
        reset: true,
        entries: [
          entry({ type: 'user', uuid: 'u', message: { role: 'user', content: 'Write both' } }),
          entry({
            type: 'assistant',
            uuid: 'a',
            message: { content: [write('t1', 'one.md'), write('t2', 'two.md')] },
          }),
        ],
      }),
    );
    const live = () => screen.queryAllByText('sessions.chat.verbLive.write').length;
    expect(live()).toBe(2);
    expect(screen.queryByText('sessions.chat.verb.write')).toBeNull();

    act(() =>
      chat.apply({
        entries: [
          entry({
            type: 'user',
            uuid: 'r',
            message: {
              role: 'user',
              content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }],
            },
          }),
        ],
      }),
    );
    expect(live()).toBe(1);
    expect(screen.getByText('sessions.chat.verb.write')).toBeTruthy();
  });

  // Breaks if only the last block of a turn is live: a command and a read made
  // together are two blocks, and the command read as run while it ran.
  it('draws a command as running beside a read made with it, with what it printed', () => {
    const chat = new Chat();
    render(<SessionChat chat={chat} agent="claude-code" readOnly />);
    act(() => {
      chat.apply({
        reset: true,
        entries: [
          entry({ type: 'user', uuid: 'u', message: { role: 'user', content: 'Test it' } }),
          entry({
            type: 'assistant',
            uuid: 'a',
            message: {
              content: [
                { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'pnpm test' } },
                { type: 'tool_use', id: 't2', name: 'Read', input: { file_path: 'a.md' } },
              ],
            },
          }),
        ],
      });
      chat.setActivity({
        verb: 'Doodling',
        detail: null,
        tail: { command: 'pnpm test', lines: ['12 passed'] },
      });
    });
    expect(screen.getByText('sessions.chat.verbLive.command')).toBeTruthy();
    expect(screen.getByText('sessions.chat.verbLive.read')).toBeTruthy();
    expect(screen.getByText('12 passed')).toBeTruthy();
  });
});

describe('a settled turn', () => {
  it('ends on the files it changed, folded to its answer once it settles', () => {
    const chat = new Chat();
    const turn = [
      entry({ type: 'user', uuid: 'u1', message: { role: 'user', content: 'Fix it' } }),
      entry({
        type: 'assistant',
        uuid: 'a1',
        timestamp: '2026-10-21T09:00:00.000Z',
        message: {
          role: 'assistant',
          content: [{ type: 'thinking', thinking: 'Look first.' }],
        },
      }),
      entry({
        type: 'assistant',
        uuid: 'a2',
        timestamp: '2026-10-21T09:00:04.000Z',
        message: {
          role: 'assistant',
          content: [
            {
              type: 'tool_use',
              id: 'e',
              name: 'Edit',
              input: { file_path: 'src/a.ts', old_string: 'a', new_string: 'a\nb' },
            },
          ],
        },
      }),
      entry({
        type: 'user',
        uuid: 'r',
        message: {
          role: 'user',
          content: [{ type: 'tool_result', tool_use_id: 'e', content: 'ok' }],
        },
      }),
      entry({
        type: 'assistant',
        uuid: 'a3',
        message: { role: 'assistant', content: [{ type: 'text', text: 'Done.' }] },
      }),
    ];
    chat.apply({ reset: true, entries: turn });
    render(<SessionChat chat={chat} agent="claude-code" readOnly />);
    // The settled turn keeps its answer and its card; its thinking folds away.
    expect(screen.getByText('Done.')).toBeTruthy();
    // One file is its row alone, no "1 file changed" head over it.
    expect(document.querySelector('[data-slot="changed-file-row"]')).toBeTruthy();
    expect(screen.queryByText('sessions.chat.changes{"count":1}')).toBeNull();
    expect(screen.queryByText('sessions.chat.thoughtFor{"seconds":4}')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /sessions\.chat\.turn\.worked/ }));
    expect(screen.getByText('sessions.chat.thoughtFor{"seconds":4}')).toBeTruthy();
  });

  // Breaks if a plan's heading shows its backticks and asterisks as the card's title.
  it('titles a plan with its heading, drawn as Markdown', () => {
    const plan = '# 1. Move `api` to **Loki**\n\nAdd the driver.';
    const chat = new Chat();
    chat.apply({
      reset: true,
      entries: [
        entry({ type: 'user', uuid: 'u1', message: { role: 'user', content: 'Plan it' } }),
        entry({
          type: 'assistant',
          uuid: 'a1',
          message: {
            role: 'assistant',
            content: [{ type: 'tool_use', id: 't', name: 'ExitPlanMode', input: { plan } }],
          },
        }),
      ],
    });
    render(<SessionChat chat={chat} agent="claude-code" readOnly />);
    expect(screen.getByText('api').tagName).toBe('CODE');
    expect(screen.queryByText(/[`*]/)).toBeNull();
    expect(screen.getByText(/^1\. Move/)).toBeTruthy();
  });

  // Regression: a folded turn kept only the last text block of its answer,
  // dropping the explanation before a command the same message ended on.
  it('keeps every block of its answer when it folds, and folds the words before its work', () => {
    const chat = new Chat();
    chat.apply({
      reset: true,
      entries: [
        entry({ type: 'user', uuid: 'u1', message: { role: 'user', content: 'Count them' } }),
        entry({
          type: 'assistant',
          uuid: 'a1',
          message: {
            role: 'assistant',
            content: [
              { type: 'text', text: 'Let me count.' },
              { type: 'tool_use', id: 't', name: 'Bash', input: { command: 'ls | wc -l' } },
            ],
          },
        }),
        entry({
          type: 'user',
          uuid: 'r',
          message: {
            role: 'user',
            content: [{ type: 'tool_result', tool_use_id: 't', content: '3' }],
          },
        }),
        entry({
          type: 'assistant',
          uuid: 'a2',
          message: {
            role: 'assistant',
            content: [
              { type: 'text', text: 'There are three.' },
              { type: 'text', text: 'Recount with ls.' },
            ],
          },
        }),
      ],
    });
    render(<SessionChat chat={chat} agent="claude-code" readOnly />);
    expect(screen.getByText('There are three.')).toBeTruthy();
    expect(screen.getByText('Recount with ls.')).toBeTruthy();
    expect(screen.queryByText('Let me count.')).toBeNull();
  });
});

describe('a command the CLI answers itself', () => {
  // Regression: `/context` drew its prompt and nothing under it.
  it('draws what it printed under its prompt, spacing kept and colours gone', () => {
    const chat = new Chat();
    render(<SessionChat chat={chat} agent="claude-code" readOnly />);
    act(() =>
      chat.apply({
        reset: true,
        entries: [
          entry({
            type: 'user',
            uuid: 'c',
            message: {
              role: 'user',
              content: '<command-name>/context</command-name>\n<command-args></command-args>',
            },
          }),
          entry({
            type: 'user',
            uuid: 'o',
            message: {
              role: 'user',
              content:
                '<local-command-stdout>\u001b[1mContext Usage\u001b[22m\n⛁ ⛀   \u001b[2mOpus 5.5\u001b[22m</local-command-stdout>',
            },
          }),
        ],
      }),
    );
    expect(screen.getByText('/context')).toBeTruthy();
    const output = screen.getByText(/Context Usage/);
    expect(output.textContent).toBe('Context Usage\n⛁ ⛀   Opus 5.5');
    expect(output.closest('pre')).toBeTruthy();

    // It is the command's whole answer: the turn keeps it once the next prompt folds it.
    act(() =>
      chat.apply({
        entries: [entry({ type: 'user', uuid: 'u2', message: { role: 'user', content: 'Next' } })],
      }),
    );
    expect(screen.getByText(/Context Usage/)).toBeTruthy();
  });
});

describe('dictation', () => {
  it('offers the mic beside send only where the workspace can hear', () => {
    voiceAvailable = false;
    const { unmount } = render(
      <SessionChat chat={new Chat()} agent="claude-code" readOnly={false} />,
    );
    expect(screen.queryByRole('button', { name: 'common.dictation.dictate' })).toBeNull();
    unmount();

    voiceAvailable = true;
    render(<SessionChat chat={new Chat()} agent="claude-code" readOnly={false} />);
    expect(screen.getByRole('button', { name: 'common.dictation.dictate' })).toBeTruthy();
  });
});

describe('a batch', () => {
  it('hands an earlier turn back as it was, so only the turn that moved redraws', () => {
    const chat = new Chat();
    const first = [
      entry({ type: 'user', uuid: 'u1', message: { role: 'user', content: 'Fix it' } }),
      entry({
        type: 'assistant',
        uuid: 'a1',
        message: { role: 'assistant', content: [{ type: 'text', text: 'Fixed.' }] },
      }),
      entry({ type: 'user', uuid: 'u2', message: { role: 'user', content: 'Ship it' } }),
    ];
    chat.apply({ reset: true, entries: first });
    const { result } = renderHook(() => useChatState(chat));
    const [settled, live] = result.current.turns;

    act(() =>
      chat.apply({
        entries: [
          entry({
            type: 'assistant',
            uuid: 'a2',
            message: { role: 'assistant', content: [{ type: 'text', text: 'Shipped.' }] },
          }),
        ],
      }),
    );

    expect(result.current.turns[0]).toBe(settled);
    expect(result.current.turns[1]).not.toBe(live);
  });

  // What breaks this: a reading that is kept when only this changed, so a
  // message queued at the start has no Send now for the whole turn.
  it('says the agent is up when nothing else changed', () => {
    const chat = new Chat();
    chat.setStarting(true);
    chat.apply({
      reset: true,
      entries: [entry({ type: 'user', uuid: 'u1', message: { role: 'user', content: 'Fix it' } })],
    });
    const { result } = renderHook(() => useChatState(chat));
    expect(result.current.starting).toBe(true);

    act(() => chat.setStarting(false));

    expect(result.current.starting).toBe(false);
  });
});

describe('files on a message', () => {
  const png = (name: string) => new File(['x'], name, { type: 'image/png' });
  const composerFiles = () => document.querySelector('[data-slot="chat-composer-attachments"]');

  beforeEach(() => {
    URL.createObjectURL = vi.fn((file: Blob) => `blob:${(file as File).name}`);
    URL.revokeObjectURL = vi.fn();
  });

  function renderAttaching(clear?: { keys: string; settleMs: number }) {
    const chat = new Chat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data), undefined, { clear });
    const files = createFileHandOff();
    render(
      <SessionChat
        chat={chat}
        agent="claude-code"
        readOnly={false}
        attach={{
          sessionId: 's1',
          files,
          unsent: createUnsentFiles(),
        }}
      />,
    );
    return { chat, files, typed };
  }

  it('holds what the paperclip picks, then puts the files in the prompt before the words and Enter', async () => {
    pasteFile.mockReset().mockResolvedValue(undefined);
    const { typed } = renderAttaching();
    const picker = screen.getByLabelText('sessions.chat.composer.attach', { selector: 'input' });
    fireEvent.change(picker, { target: { files: [png('a.png'), png('b.png')] } });
    expect(screen.getByRole('img', { name: 'a.png' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'b.png' })).toBeTruthy();

    vi.useFakeTimers();
    const field = screen.getByPlaceholderText(
      'sessions.chat.composer.placeholder{"agent":"Claude Code"}',
    );
    fireEvent.change(field, { target: { value: 'What is in these?' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await act(async () => {});
    await act(async () => {});
    await act(async () => {});
    // One after another, in the order they were picked, so their paths read in that order.
    expect(pasteFile.mock.calls.map(([file]) => (file as File).name)).toEqual(['a.png', 'b.png']);
    // The words wait for the host to paste the paths ahead of them.
    expect(typed).toEqual([]);
    await enterDelay();
    expect(typed).toEqual(['What is in these?', '\r']);
    expect(composerFiles()).toBeNull();
    vi.useRealTimers();
  });

  it('sends files alone, and takes what the pane hands it from a drop or a paste', async () => {
    pasteFile.mockReset().mockResolvedValue(undefined);
    const { files, typed } = renderAttaching();
    act(() => files.deliver([png('dropped.png')]));
    expect(screen.getByRole('img', { name: 'dropped.png' })).toBeTruthy();

    vi.useFakeTimers();
    fireEvent.click(screen.getByRole('button', { name: 'sessions.chat.composer.send' }));
    await act(async () => {});
    await act(async () => {});
    expect(pasteFile).toHaveBeenCalledTimes(1);
    await enterDelay();
    expect(typed).toEqual(['\r']);
    vi.useRealTimers();
  });

  it('keeps the words and the file that did not arrive, says why, and submits nothing', async () => {
    pasteFile.mockReset().mockRejectedValue(new Error('The host is offline'));
    const { files, typed } = renderAttaching();
    act(() => files.deliver([png('trace.png')]));
    const field = screen.getByPlaceholderText(
      'sessions.chat.composer.placeholder{"agent":"Claude Code"}',
    );
    fireEvent.change(field, { target: { value: 'Look at this' } });
    fireEvent.keyDown(field, { key: 'Enter' });

    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toContain('sessions.session.file.failedTitle'),
    );
    expect(screen.getByRole('img', { name: 'trace.png' })).toBeTruthy();
    expect((field as HTMLTextAreaElement).value).toBe('Look at this');
    expect(typed).toEqual([]);
  });

  // What breaks this: a second try that empties the prompt and pastes only the
  // file that had failed, so the first is lost from a message that shows it.
  it.each([
    [
      'every file again into a prompt it empties',
      { keys: 'CLEAR', settleMs: 10 },
      ['a', 'b', 'a', 'b'],
    ],
    ['only the one that failed into a prompt it leaves', undefined, ['a', 'b', 'b']],
  ])('tries again with %s', async (_name, clear, pasted) => {
    vi.useFakeTimers();
    pasteFile
      .mockReset()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('The host is offline'))
      .mockResolvedValue(undefined);
    const { files, typed } = renderAttaching(clear);
    pasteFile.mock.calls.length = 0;
    act(() => files.deliver([png('a'), png('b')]));
    const send = async () => {
      fireEvent.click(screen.getByRole('button', { name: 'sessions.chat.composer.send' }));
      await act(async () => vi.runAllTimersAsync());
    };
    await send();
    expect(typed).toEqual(clear ? ['CLEAR'] : []);
    await send();
    expect(pasteFile.mock.calls.map(([file]) => (file as File).name)).toEqual(pasted);
    expect(typed).toEqual(clear ? ['CLEAR', 'CLEAR', '\r'] : ['\r']);
    expect(composerFiles()).toBeNull();
    vi.useRealTimers();
  });

  // What breaks this: what was queued going with a file the failed upload left in
  // the prompt, or never going where the prompt is emptied.
  it.each([
    [undefined, []],
    [{ keys: 'CLEAR', settleMs: 10 }, ['CLEAR', 'CLEAR', 'Queued', '\r']],
  ])('sends what was queued after a failed upload, unless a file is left', async (clear, went) => {
    vi.useFakeTimers();
    const { chat, files, typed } = renderAttaching(clear);
    pasteFile
      .mockReset()
      .mockImplementationOnce(async () => void chat.post('Queued'))
      .mockRejectedValueOnce(new Error('The host is offline'));
    act(() => files.deliver([png('a'), png('b')]));
    fireEvent.click(screen.getByRole('button', { name: 'sessions.chat.composer.send' }));
    await act(async () => vi.runAllTimersAsync());
    expect(typed).toEqual(went);
    vi.useRealTimers();
  });

  // What breaks this: a permission that opens while a file uploads, allowed by
  // the message's Enter, or a file it swallowed never sent.
  it('waits for the answer to what the agent asks while a file uploads', async () => {
    vi.useFakeTimers();
    let arrive: () => void = () => {};
    pasteFile.mockReset().mockReturnValue(
      new Promise<void>((resolve) => {
        arrive = resolve;
      }),
    );
    const { chat, files, typed } = renderAttaching();
    act(() => files.deliver([png('a.png')]));
    fireEvent.click(screen.getByRole('button', { name: 'sessions.chat.composer.send' }));
    await act(async () => {});
    act(() => chat.setAsking('open'));
    pasteFile.mockResolvedValue(undefined);
    await act(async () => arrive());
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(typed).toEqual([]);
    act(() => chat.setAsking(null));
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(typed).toEqual(['\r']);
    // The question took the first for its own keys.
    expect(pasteFile).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  // What breaks this: a second file pasted into the question that opened over
  // the first, or the first, which the question took, left out.
  it('starts over with both files once a question over the first is answered', async () => {
    vi.useFakeTimers();
    const { chat, files, typed } = renderAttaching();
    const put: string[] = [];
    pasteFile.mockReset().mockImplementation(async (file) => {
      put.push((file as File).name);
      if (put.length === 1) chat.setAsking('open');
    });
    act(() => files.deliver([png('a.png'), png('b.png')]));
    fireEvent.click(screen.getByRole('button', { name: 'sessions.chat.composer.send' }));
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    expect(put).toEqual(['a.png']);
    act(() => chat.setAsking(null));
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    expect(put).toEqual(['a.png', 'a.png', 'b.png']);
    expect(typed).toEqual(['\r']);
    vi.useRealTimers();
  });

  // What breaks this: a message sent as the prompt is being emptied for a
  // file, whose words the file's path lands among.
  it('holds a message from the moment its prompt is emptied for a file', async () => {
    vi.useFakeTimers();
    const { chat, files, typed } = renderAttaching({ keys: 'CLEAR', settleMs: 100 });
    pasteFile.mockReset().mockResolvedValue(undefined);
    act(() => files.deliver([png('a.png')]));
    fireEvent.click(screen.getByRole('button', { name: 'sessions.chat.composer.send' }));
    await act(async () => vi.advanceTimersByTimeAsync(20));
    expect(typed).toEqual(['CLEAR']);
    act(() => void chat.post('Another'));
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(typed).toEqual(['CLEAR']);
    vi.useRealTimers();
  });

  // What breaks this: a Send now that does nothing, for as long as files upload.
  it('offers no Send now on a queued message while files go', async () => {
    vi.useFakeTimers();
    let arrive: () => void = () => {};
    pasteFile.mockReset().mockReturnValue(
      new Promise<void>((resolve) => {
        arrive = resolve;
      }),
    );
    const { chat, files } = renderAttaching();
    act(() =>
      chat.apply({
        reset: true,
        entries: [entry({ type: 'user', uuid: 'u1', message: { role: 'user', content: 'Go' } })],
      }),
    );
    act(() => chat.post('Later'));
    const sendNow = () => screen.queryByRole('button', { name: 'common.chat.queue.sendNow' });
    expect(sendNow()).not.toBeNull();
    act(() => files.deliver([png('a.png')]));
    fireEvent.click(screen.getByRole('button', { name: 'sessions.chat.composer.send' }));
    await act(async () => {});
    expect(sendNow()).toBeNull();
    await act(async () => arrive());
    await act(async () => vi.advanceTimersByTimeAsync(2000));
    expect(sendNow()).not.toBeNull();
    vi.useRealTimers();
  });

  // What breaks this: a file the question took for its own keys let go of when a
  // later one fails, so the next try goes without it.
  it('keeps every file when one fails after the agent asked something', async () => {
    vi.useFakeTimers();
    const { chat, files } = renderAttaching();
    pasteFile
      .mockReset()
      .mockResolvedValueOnce(undefined)
      .mockImplementationOnce(async () => {
        chat.setAsking('open');
        throw new Error('The host is offline');
      });
    act(() => files.deliver([png('a.png'), png('b.png')]));
    fireEvent.click(screen.getByRole('button', { name: 'sessions.chat.composer.send' }));
    await act(async () => vi.runAllTimersAsync());
    expect(document.querySelectorAll('[data-slot="chat-composer-attachments"] img')).toHaveLength(
      2,
    );
    vi.useRealTimers();
  });

  // What breaks this: Allow pressed while files upload emptying the prompt of
  // them, or a prompt left alone for good after a message with files.
  it('leaves the prompt alone while files go, and not after', async () => {
    vi.useFakeTimers();
    const { chat, files, typed } = renderAttaching({ keys: 'CLEAR', settleMs: 10 });
    let arrive: () => void = () => {};
    pasteFile.mockReset().mockImplementation(() => {
      chat.setAsking('held');
      return new Promise<void>((resolve) => {
        arrive = resolve;
      });
    });
    act(() => files.deliver([png('a.png')]));
    fireEvent.click(screen.getByRole('button', { name: 'sessions.chat.composer.send' }));
    await act(async () => vi.advanceTimersByTimeAsync(100));
    chat.interrupt();
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    expect(typed.splice(0)).toEqual(['CLEAR']);
    await act(async () => arrive());
    await act(async () => vi.advanceTimersByTimeAsync(1750));
    expect(typed.splice(0)).toEqual(['\r']);
    act(() => chat.setAsking('open'));
    await act(async () => vi.advanceTimersByTimeAsync(100));
    expect(typed.splice(0)).toEqual(['\u001b']);

    act(() => chat.setAsking('held'));
    chat.interrupt();
    expect(typed).toEqual(['CLEAR']);
    vi.useRealTimers();
  });

  // What breaks this: Claude Code holding its permission back until the file is
  // gone from its prompt, and the chat holding the file until it is answered.
  it('sends a file that keeps the agent from asking', async () => {
    vi.useFakeTimers();
    const { chat, files, typed } = renderAttaching();
    pasteFile.mockReset().mockImplementation(async () => chat.setAsking('held'));
    act(() => files.deliver([png('a.png'), png('b.png')]));
    fireEvent.click(screen.getByRole('button', { name: 'sessions.chat.composer.send' }));
    await act(async () => vi.runAllTimersAsync());
    expect(pasteFile).toHaveBeenCalledTimes(2);
    expect(typed).toEqual(['\r']);
    vi.useRealTimers();
  });

  it('keeps what was written while the files uploaded, which the message did not carry', async () => {
    let arrive: () => void = () => {};
    pasteFile.mockReset().mockReturnValue(
      new Promise<void>((resolve) => {
        arrive = resolve;
      }),
    );
    const { files, typed } = renderAttaching();
    act(() => files.deliver([png('trace.png')]));
    const field = screen.getByPlaceholderText(
      'sessions.chat.composer.placeholder{"agent":"Claude Code"}',
    );
    fireEvent.change(field, { target: { value: 'Look at this' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    fireEvent.change(field, { target: { value: 'Look at this, and the log' } });

    vi.useFakeTimers();
    await act(async () => arrive());
    await act(async () => vi.runAllTimersAsync());
    expect(typed).toEqual(['Look at this', '\r']);
    expect((field as HTMLTextAreaElement).value).toBe('Look at this, and the log');
    expect(composerFiles()).toBeNull();
    vi.useRealTimers();
  });

  // What breaks this: an image held as its bare name, a document drawn as a
  // broken picture, or a cross that takes the wrong file off.
  it('previews an image it holds, opens it whole, and keeps a chip for the rest', () => {
    const { files } = renderAttaching();
    const notes = new File(['x'], 'notes.pdf', { type: 'application/pdf' });
    // A pasted screenshot can come with no type: its name says it is one.
    act(() => files.deliver([notes, png('a.png'), new File(['x'], 'b.PNG')]));
    expect(screen.getByRole('img', { name: 'a.png' }).getAttribute('src')).toBe('blob:a.png');
    expect(screen.getByRole('img', { name: 'b.PNG' }).getAttribute('src')).toBe('blob:b.PNG');
    expect(screen.getByText('notes.pdf')).toBeTruthy();
    expect(screen.queryByRole('img', { name: 'notes.pdf' })).toBeNull();

    fireEvent.click(
      screen.getByRole('button', { name: 'common.chat.images.open{"name":"a.png"}' }),
    );
    const viewer = screen.getByRole('dialog');
    expect(within(viewer).getByRole('img').getAttribute('src')).toBe('blob:a.png');
    fireEvent.click(within(viewer).getByRole('button', { name: 'common.close' }));

    const remove = (name: string) =>
      fireEvent.click(
        document.querySelector(
          `[aria-label='sessions.chat.composer.removeAttachment{"name":"${name}"}']`,
        ) as HTMLElement,
      );
    remove('a.png');
    expect(document.querySelector('img[alt="a.png"]')).toBeNull();
    expect(document.querySelector('img[alt="b.PNG"]')).toBeTruthy();
    remove('b.PNG');
    remove('notes.pdf');
    expect(composerFiles()).toBeNull();
  });

  // What breaks this: a sent image shown as "1 file" until the transcript has it.
  it('draws the images of a message on its way, and counts its other files', async () => {
    pasteFile.mockReset().mockResolvedValue(undefined);
    const { files } = renderAttaching();
    act(() =>
      files.deliver([png('a.png'), new File(['x'], 'notes.pdf', { type: 'application/pdf' })]),
    );
    vi.useFakeTimers();
    fireEvent.click(screen.getByRole('button', { name: 'sessions.chat.composer.send' }));
    // Past the uploads and the pause before the words, not the card's own wait.
    await act(() => vi.advanceTimersByTimeAsync(3_000));
    const sent = document.querySelector('[data-slot="chat-user-message"]') as HTMLElement;
    expect(within(sent).getByRole('img', { name: 'a.png' }).getAttribute('src')).toBe('blob:a.png');
    expect(within(sent).getByText('sessions.chat.files{"count":1}')).toBeTruthy();
    vi.useRealTimers();
  });

  it('says why a file was turned away rather than dropping it', () => {
    const { files } = renderAttaching();
    act(() => files.deliver([new File(['x'], 'tool.exe', { type: 'application/x-msdownload' })]));
    expect(screen.queryByText('tool.exe')).toBeNull();
    expect(screen.getByText(/sessions\.chat\.composer\.attachNotSupported/)).toBeTruthy();
  });

  it('offers no paperclip to a reader who cannot put files on the host', () => {
    render(<SessionChat chat={new Chat()} agent="claude-code" readOnly={false} />);
    expect(screen.queryByRole('button', { name: 'sessions.chat.composer.attach' })).toBeNull();
  });
});

describe('a message not sent', () => {
  const field = () =>
    screen.getByPlaceholderText<HTMLTextAreaElement>(
      'sessions.chat.composer.placeholder{"agent":"Claude Code"}',
    );
  const open = (sessionId?: string) => {
    const chat = new Chat();
    chat.connect(() => {});
    return render(
      <SessionChat chat={chat} agent="claude-code" readOnly={false} sessionId={sessionId} />,
    );
  };

  // What breaks this: a draft held in the composer alone, lost on opening
  // another session, or one session's draft drawn in another's.
  it('is there on coming back to its session, only there, and gone once sent', async () => {
    const first = open('draft-1');
    fireEvent.change(field(), { target: { value: 'Half a thought' } });
    first.unmount();
    const other = open('draft-2');
    expect(field().value).toBe('');
    other.unmount();
    const back = open('draft-1');
    expect(field().value).toBe('Half a thought');
    fireEvent.keyDown(field(), { key: 'Enter' });
    // The send ends after its composer has left.
    back.unmount();
    await act(async () => {});
    open('draft-1');
    expect(field().value).toBe('');
  });

  it('of a guest, who has no session of their own, is kept nowhere', () => {
    const guest = open();
    fireEvent.change(field(), { target: { value: 'A guest writes' } });
    expect(field().value).toBe('A guest writes');
    guest.unmount();
    open();
    expect(field().value).toBe('');
  });
});

describe('questions the agent asks', () => {
  const ask = entry({
    type: 'assistant',
    uuid: 'a1',
    message: {
      role: 'assistant',
      content: [
        {
          type: 'tool_use',
          id: 'q1',
          name: 'AskUserQuestion',
          input: {
            questions: [
              {
                header: 'Scope',
                question: 'What should it cover?',
                multiSelect: false,
                options: [{ label: 'Tokens' }, { label: 'Components' }],
              },
              {
                header: 'Platforms',
                question: 'Which platforms?',
                multiSelect: true,
                options: [{ label: 'Web' }, { label: 'iOS' }, { label: 'Android' }],
              },
            ],
          },
        },
      ],
    },
  });
  const prompt = entry({
    type: 'user',
    uuid: 'u1',
    message: { role: 'user', content: 'Set it up' },
  });
  const result = (content: string, isError = false) =>
    entry({
      type: 'user',
      uuid: 'r1',
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'q1', content, is_error: isError }],
      },
    });

  it('takes the composer’s place and sends the picker the keys for every answer at once', () => {
    vi.useFakeTimers();
    const chat = new Chat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data));
    chat.apply({ reset: true, entries: [prompt, ask] });
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    // The picker holds the terminal's input: a message typed now would land in it.
    expect(
      screen
        .getByPlaceholderText('sessions.chat.composer.placeholder{"agent":"Claude Code"}')
        .closest('[hidden]'),
    ).not.toBeNull();
    expect(screen.getByText('What should it cover?')).toBeTruthy();

    // Picking the one choice moves on; the several toggle.
    fireEvent.click(screen.getByRole('button', { name: /Components/ }));
    expect(screen.getByText('Which platforms?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Web/ }));
    fireEvent.click(screen.getByRole('button', { name: /Android/ }));
    fireEvent.click(screen.getByRole('button', { name: /iOS/ }));
    fireEvent.click(screen.getByRole('button', { name: /iOS/ }));
    expect(typed).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'common.chat.question.submit{"count":2}' }));
    act(() => vi.runAllTimers());
    const down = '\u001b[B';
    expect(typed).toEqual(['2', '1', '3', down, down, down, down, '\r', '1']);
    vi.useRealTimers();
  });

  it('waits for an answer to every question before Submit, and Dismiss is Escape', () => {
    vi.useFakeTimers();
    const chat = new Chat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data));
    chat.apply({ reset: true, entries: [prompt, ask] });
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    fireEvent.change(screen.getByLabelText('common.chat.question.ownAnswerLabel'), {
      target: { value: 'Only icons' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'common.chat.question.next' }));
    const submit = screen.getByRole('button', { name: 'common.chat.question.submit{"count":2}' });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    const dismiss = screen.getByRole('button', { name: 'common.chat.question.dismiss' });
    fireEvent.click(dismiss);
    fireEvent.click(dismiss);
    expect(typed).toEqual(['\u001b']);
    // A dialog that took the key for something else is still there to decline.
    act(() => vi.advanceTimersByTime(10_000));
    fireEvent.click(dismiss);
    expect(typed).toEqual(['\u001b', '\u001b']);
    vi.useRealTimers();
    // Nothing was answered, so nothing says that answers are on their way.
    expect(screen.queryByText(/question\.sending/)).toBeNull();
  });

  // What breaks this: the answers held in the card alone, gone with the chat
  // when another session was opened, or shown on a card they were not given to.
  it('keeps the answers for the session until its next card, a dismissal the host may have lost included', () => {
    const open = (sessionId: string, asked = ask) => {
      const chat = new Chat();
      chat.connect(() => {});
      chat.apply({ reset: true, entries: [prompt, asked] });
      return render(
        <SessionChat chat={chat} agent="claude-code" readOnly={false} sessionId={sessionId} />,
      );
    };
    const own = () =>
      screen.getByLabelText<HTMLTextAreaElement>('common.chat.question.ownAnswerLabel');
    const first = open('kept-1');
    fireEvent.click(screen.getByRole('button', { name: /Components/ }));
    fireEvent.click(screen.getByRole('button', { name: /iOS/ }));
    fireEvent.change(own(), { target: { value: 'and watchOS' } });
    first.unmount();

    const other = open('kept-2');
    expect(screen.getByText('What should it cover?')).toBeTruthy();
    expect(own().value).toBe('');
    other.unmount();

    const back = open('kept-1');
    expect(screen.getByText('Which platforms?')).toBeTruthy();
    expect(own().value).toBe('and watchOS');
    // A digit typed next goes on with the words; on an option it would pick it.
    expect(document.activeElement).toBe(own());
    expect(screen.getByRole('button', { name: /iOS/ }).getAttribute('aria-pressed')).toBe('true');
    back.unmount();

    // What breaks this: forgetting them on the press, when the connection is
    // down and the agent, never told, still asks.
    const again = open('kept-1');
    fireEvent.click(screen.getByRole('button', { name: 'common.chat.question.dismiss' }));
    expect(own().value).toBe('and watchOS');
    again.unmount();

    open('kept-1', lone);
    expect(own().value).toBe('');
  });

  it('keeps what was answered, says when they were dismissed, and gives the composer back', () => {
    const chat = new Chat();
    chat.apply({
      reset: true,
      entries: [
        prompt,
        ask,
        result(
          'Your questions have been answered: "What should it cover?"="Components", "Which platforms?"="Web, Linux". You can now continue with these answers in mind.',
        ),
      ],
    });
    const { unmount } = render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    expect(screen.getByText('Components')).toBeTruthy();
    expect(screen.getByText('Web, Linux')).toBeTruthy();
    expect(
      screen
        .getByPlaceholderText('sessions.chat.composer.placeholder{"agent":"Claude Code"}')
        .closest('[hidden]'),
    ).toBeNull();
    unmount();

    const declined = new Chat();
    declined.apply({
      reset: true,
      entries: [prompt, ask, result("The user doesn't want to proceed with this tool use.", true)],
    });
    render(<SessionChat chat={declined} agent="claude-code" readOnly={false} />);
    expect(screen.getByText('sessions.chat.question.dismissed')).toBeTruthy();
  });

  // What breaks this: an answer looked up by the question without the remark
  // before it, or a question passed over drawn with a check.
  it('folds what the agent said under its question, and checks only what was answered', () => {
    const remarked = entry({
      type: 'assistant',
      uuid: 'a3',
      message: {
        role: 'assistant',
        content: [
          {
            type: 'tool_use',
            id: 'q1',
            name: 'AskUserQuestion',
            input: {
              questions: [
                {
                  question: 'Two branches are open. Which one should it target?',
                  options: [{ label: 'main (Recommended)' }, { label: 'next' }],
                },
                { question: 'Tag it?', options: [{ label: 'Yes' }, { label: 'No' }] },
              ],
            },
          },
        ],
      },
    });
    const chat = new Chat();
    chat.apply({
      reset: true,
      entries: [
        prompt,
        remarked,
        result(
          'Your questions have been answered: "Two branches are open. Which one should it target?"="main (Recommended), next". You can now continue with these answers in mind.',
        ),
      ],
    });
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    const answer = screen.getByText('main, next');
    expect(answer.closest('dd')?.querySelector('svg')).toBeTruthy();
    const blank = screen.getByText('sessions.chat.question.noAnswer');
    expect(blank.closest('dd')?.querySelector('svg')).toBeNull();
    expect(screen.queryByText('Two branches are open.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Which one should it target?' }));
    expect(screen.getByText('Two branches are open.')).toBeTruthy();
  });

  const lone = entry({
    type: 'assistant',
    uuid: 'a2',
    message: {
      role: 'assistant',
      content: [
        {
          type: 'tool_use',
          id: 'q2',
          name: 'AskUserQuestion',
          input: {
            questions: [
              {
                header: 'Scope',
                question: 'What should it cover?',
                multiSelect: false,
                options: [{ label: 'Tokens' }, { label: 'Components' }],
              },
            ],
          },
        },
      ],
    },
  });

  it('answers a lone question with one pick, by its number from where focus lands', () => {
    vi.useFakeTimers();
    const chat = new Chat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data));
    chat.apply({ reset: true, entries: [prompt, lone] });
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    expect(screen.getByText('Scope')).toBeTruthy();
    // Focus is on the first option, so the number keys answer without a click.
    const first = screen.getByRole('button', { name: /Tokens/ });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: '2' });
    act(() => vi.runAllTimers());
    // The picker sends a lone one-choice question on the pick: no review to confirm.
    expect(typed).toEqual(['2']);
    expect(screen.getAllByText(/question\.sending/).length).toBeGreaterThan(0);
    vi.useRealTimers();
  });

  // What breaks this: an answer that reached nothing drawn as on its way for
  // good, or taken back with what the person wrote and no word on why.
  it('says that the question did not open, and keeps what was answered to send again', () => {
    vi.useFakeTimers();
    const chat = new Chat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data), undefined, { clear: { keys: 'CLEAR', settleMs: 10 } });
    chat.apply({ reset: true, entries: [prompt, lone] });
    act(() => chat.setAsking('held'));
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    const own = screen.getByLabelText('common.chat.question.ownAnswerLabel');
    fireEvent.change(own, { target: { value: 'Only icons' } });
    fireEvent.keyDown(own, { key: 'Enter' });
    expect(screen.getAllByText(/question\.sending/).length).toBeGreaterThan(0);
    act(() => vi.advanceTimersByTime(7000));
    expect(screen.queryByText(/question\.sending/)).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('sessions.chat.question.closed');
    expect((own as HTMLTextAreaElement).value).toBe('Only icons');
    // It opened: what kept it closed is no longer said.
    act(() => chat.setAsking('open'));
    expect(screen.queryByRole('alert')).toBeNull();
    act(() => chat.setAsking('held'));

    const dismiss = () => screen.getByRole('button', { name: /question\.dismiss/ });
    fireEvent.click(dismiss());
    expect((dismiss() as HTMLButtonElement).disabled).toBe(true);
    act(() => vi.advanceTimersByTime(7000));
    expect(screen.getByRole('alert').textContent).toContain('sessions.chat.question.closed');
    typed.length = 0;
    fireEvent.click(dismiss());
    expect(screen.queryByRole('alert')).toBeNull();
    act(() => chat.setAsking('open'));
    act(() => vi.advanceTimersByTime(100));
    expect(typed).toEqual(['CLEAR', '\u001b']);
    vi.useRealTimers();
  });

  // What breaks this: an answer the agent took only a part of, back on the card
  // with no word on why; or that said of the next question too.
  it('says that the agent did not take the answer, of that question alone', async () => {
    vi.useFakeTimers();
    const chat = new Chat();
    chat.connect(() => {});
    const asked = lone.replace('"questions"', '"dialog":"zcode","questions"');
    chat.apply({ reset: true, entries: [prompt, asked] });
    render(<SessionChat chat={chat} agent="zcode" readOnly={false} />);
    const own = screen.getByLabelText('common.chat.question.ownAnswerLabel');
    fireEvent.change(own, { target: { value: 'Only icons' } });
    fireEvent.keyDown(own, { key: 'Enter' });
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(screen.getByRole('alert').textContent).toContain('sessions.chat.question.lost');
    fireEvent.click(screen.getByRole('button', { name: 'common.dismiss' }));
    expect(screen.queryByRole('alert')).toBeNull();
    // Given again: no longer said while it is on its way, and said once it is lost too.
    for (const given of [1, 2]) {
      fireEvent.keyDown(own, { key: 'Enter' });
      expect(screen.queryByRole('alert'), `${given}`).toBeNull();
      await act(() => vi.advanceTimersByTimeAsync(60_000));
      expect(screen.getByRole('alert').textContent).toContain('sessions.chat.question.lost');
    }
    const opened = [`┌─Question 1/1: Icons${'─'.repeat(18)}┐`, `└${'─'.repeat(38)}┘`];
    // One its terminal has no room to show is said to have no room there, not to be lost.
    act(() => chat.setPicker(readAgentPicker(opened, 'zcode')));
    fireEvent.change(own, { target: { value: 'Only icons '.repeat(60) } });
    fireEvent.keyDown(own, { key: 'Enter' });
    await act(() => vi.advanceTimersByTimeAsync(100));
    expect(screen.getByRole('alert').textContent).toContain('sessions.chat.question.cramped');
    const result = { type: 'tool_result', tool_use_id: 'q2', content: 'Tokens' };
    const next = entry({ type: 'user', uuid: 'r2', message: { role: 'user', content: [result] } });
    act(() => chat.apply({ reset: false, entries: [next] }));
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.queryByRole('alert')).toBeNull();
    vi.useRealTimers();
  });

  // What breaks this: a guest's answer, or Stop, that goes nowhere without a word;
  // or a draft blamed for a question that went away.
  it('says why nothing went where a held-back question cannot be opened, and only then', () => {
    vi.useFakeTimers();
    const guest = new Chat();
    guest.connect(() => {});
    guest.apply({ reset: true, entries: [prompt, lone] });
    act(() => guest.setAsking('held'));
    const { unmount } = render(<SessionChat chat={guest} agent={null} readOnly={false} />);
    fireEvent.click(screen.getByRole('button', { name: /Tokens/ }));
    expect(screen.getByRole('alert').textContent).toContain('sessions.chat.question.closed');
    expect(screen.queryByText(/question\.sending/)).toBeNull();
    unmount();

    const working = new Chat();
    working.connect(() => {});
    working.apply({ reset: true, entries: [prompt] });
    act(() => working.setAsking('held'));
    const stop = render(<SessionChat chat={working} agent={null} readOnly={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'sessions.chat.composer.stop' }));
    expect(screen.getByRole('alert').textContent).toContain('sessions.chat.question.closed');
    stop.unmount();

    const chat = new Chat();
    chat.connect(() => {}, undefined, { clear: { keys: 'CLEAR', settleMs: 10 } });
    chat.apply({ reset: true, entries: [prompt, lone] });
    act(() => chat.setAsking('held'));
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    fireEvent.click(screen.getByRole('button', { name: /Tokens/ }));
    act(() => chat.setAsking(null));
    act(() => vi.advanceTimersByTime(3000));
    expect(screen.queryByText(/question\.sending/)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    vi.useRealTimers();
  });

  // What breaks this: Stop, or Dismiss, that types nothing into a terminal behind a
  // link that is down, and says nothing.
  it('says that Stop did not go to an agent whose screen is silent, while the turn goes on', () => {
    vi.useFakeTimers();
    const chat = new Chat();
    const typed: string[] = [];
    const hermes = { stop: '\u0003', stopQuitsMs: 2500 };
    chat.connect((data) => typed.push(data), undefined, hermes);
    chat.apply({ reset: true, entries: [prompt] });
    act(() => chat.setActivity({ verb: null, detail: null }));
    render(<SessionChat chat={chat} agent="hermes" readOnly={false} />);
    act(() => vi.advanceTimersByTime(2000));
    const stop = () => screen.getByRole('button', { name: 'sessions.chat.composer.stop' });
    fireEvent.click(stop());
    expect(typed).toEqual([]);
    expect(screen.getByRole('alert').textContent).toContain('sessions.chat.stopNotHeard');
    act(() => chat.setActivity({ verb: null, detail: null }));
    fireEvent.click(stop());
    expect(typed).toEqual(['\u0003']);
    expect(screen.queryByRole('alert')).toBeNull();
    // Nor is it said once the turn is over.
    act(() => vi.advanceTimersByTime(2000));
    expect(screen.getByRole('alert').textContent).toContain('sessions.chat.stopNotHeard');
    act(() => {
      chat.setActivity(null);
      chat.setAtRest(true);
      vi.advanceTimersByTime(5000);
    });
    expect(screen.queryByRole('alert')).toBeNull();
    vi.useRealTimers();
  });

  it('offers no Dismiss where the chat’s source takes no key', () => {
    const chat = new Chat();
    chat.connect(() => {}, undefined, { interruptible: false });
    chat.apply({ reset: true, entries: [prompt, lone] });
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    expect(screen.getByRole('button', { name: /Tokens/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'common.chat.question.dismiss' })).toBeNull();
  });

  it('moves on with Enter from an answer in the person’s own words', () => {
    vi.useFakeTimers();
    const chat = new Chat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data));
    chat.apply({ reset: true, entries: [prompt, lone] });
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    const own = screen.getByLabelText('common.chat.question.ownAnswerLabel');
    fireEvent.keyDown(own, { key: 'Enter' });
    expect(typed).toEqual([]);
    fireEvent.change(own, { target: { value: 'Only icons' } });
    fireEvent.keyDown(own, { key: 'Enter' });
    act(() => vi.runAllTimers());
    expect(typed).toEqual(['3', 'Only icons', '\r']);
    vi.useRealTimers();
  });

  it('keeps the answers to send again when nothing is there to type them', () => {
    const chat = new Chat();
    chat.apply({ reset: true, entries: [prompt, lone] });
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    fireEvent.click(screen.getByRole('button', { name: /Components/ }));
    expect(screen.queryByText(/question\.sending/)).toBeNull();
    const submit = screen.getByRole('button', { name: 'common.chat.question.submit{"count":1}' });
    expect((submit as HTMLButtonElement).disabled).toBe(false);
  });

  it('shows a watcher that the agent is waiting, with nothing to answer it with', () => {
    const chat = new Chat();
    chat.apply({ reset: true, entries: [prompt, ask] });
    render(<SessionChat chat={chat} agent="claude-code" readOnly />);
    expect(screen.getByText('sessions.chat.question.waiting')).toBeTruthy();
    expect(screen.queryByText('What should it cover?')).toBeNull();
  });
});

describe('a long conversation', () => {
  const turn = (n: number) => [
    entry({ type: 'user', uuid: `u${n}`, message: { role: 'user', content: `Prompt ${n}` } }),
    entry({
      type: 'assistant',
      uuid: `a${n}`,
      message: { role: 'assistant', content: [{ type: 'text', text: `Reply ${n}` }] },
    }),
  ];

  /**
   * The browser's observer, which jsdom lacks: `reach` puts the elements it
   * watches in view, as a reader scrolling to the chat's top does.
   */
  function observeIntersections() {
    const watched = new Map<Element, IntersectionObserverCallback>();
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(private readonly callback: IntersectionObserverCallback) {}
        observe(element: Element) {
          watched.set(element, this.callback);
        }
        disconnect() {
          for (const [element, callback] of watched) {
            if (callback === this.callback) watched.delete(element);
          }
        }
      },
    );
    return {
      reach(element: Element) {
        const callback = watched.get(element);
        if (!callback) throw new Error('the element is not watched');
        act(() =>
          callback(
            [{ isIntersecting: true, target: element } as IntersectionObserverEntry],
            {} as IntersectionObserver,
          ),
        );
      },
    };
  }

  it('draws its latest turns, and the earlier ones a page at a time as the reader nears its top', () => {
    vi.useFakeTimers();
    const observer = observeIntersections();
    const chat = new Chat();
    chat.apply({ reset: true, entries: Array.from({ length: 90 }, (_, i) => turn(i + 1)).flat() });
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    expect(screen.getByText('Prompt 90')).toBeTruthy();
    expect(screen.getByText('Prompt 51')).toBeTruthy();
    expect(screen.queryByText('Prompt 50')).toBeNull();

    observer.reach(screen.getByRole('status', { name: 'sessions.chat.earlier' }));
    expect(screen.getByText('Prompt 11')).toBeTruthy();
    expect(screen.queryByText('Prompt 10')).toBeNull();

    observer.reach(screen.getByRole('status', { name: 'sessions.chat.earlier' }));
    expect(screen.getByText('Prompt 1')).toBeTruthy();
    expect(screen.queryByRole('status', { name: 'sessions.chat.earlier' })).toBeNull();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    // Ninety turns drawn and two more pages: 2.6s alone, past vitest's 5s
    // default when the whole repository's suites run side by side.
  }, 15_000);

  it('opens a Claude Code conversation with its mascot, at its first turn only', () => {
    // What breaks this: a chat that starts straight at the first message, the
    // mascot standing over a middle turn as if the conversation began there,
    // or another agent wearing it.
    vi.useFakeTimers();
    const observer = observeIntersections();
    const mascot = (from: HTMLElement) => from.querySelector('[data-slot="claude-code-mascot"]');
    const chat = new Chat();
    const { container, unmount } = render(
      <SessionChat chat={chat} agent="claude-code" readOnly={false} />,
    );
    expect(screen.getByText('sessions.chat.empty.title')).toBeTruthy();
    expect(mascot(container)).toBeTruthy();

    act(() =>
      chat.apply({
        reset: true,
        entries: Array.from({ length: 41 }, (_, i) => turn(i + 1)).flat(),
      }),
    );
    expect(screen.queryByText('Prompt 1')).toBeNull();
    expect(mascot(container)).toBeNull();

    observer.reach(screen.getByRole('status', { name: 'sessions.chat.earlier' }));
    act(() => vi.runAllTimers());
    const first = screen.getByText('Prompt 1');
    const drawn = mascot(container);
    if (!drawn) throw new Error('the conversation opens with no mascot');
    expect(drawn.compareDocumentPosition(first)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    unmount();

    const codex = new Chat();
    const other = render(<SessionChat chat={codex} agent="codex" readOnly={false} />);
    expect(mascot(other.container)).toBeNull();
    act(() => codex.apply({ reset: true, entries: turn(1) }));
    expect(screen.getByText('Prompt 1')).toBeTruthy();
    expect(mascot(other.container)).toBeNull();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }, 15_000);

  it('has the version, the model and the folder beside the mascot, as the terminal prints them', () => {
    // What breaks this: the head without what the terminal says there, or a
    // model named before the agent answered on one.
    const line = (value: object) => entry({ ...value, version: '2.1.358', cwd: '/home/sam/atlas' });
    const chat = new Chat();
    const { container } = render(<SessionChat chat={chat} agent="claude-code" readOnly />);
    const beside = () =>
      container.querySelector('[data-slot="claude-code-mascot"]')?.nextElementSibling?.textContent;
    act(() =>
      chat.apply({
        reset: true,
        history: 'end',
        entries: [
          line({ type: 'user', uuid: 'u1', message: { role: 'user', content: 'Fix the wallet' } }),
        ],
      }),
    );
    expect(beside()).toBe('Claude Code v2.1.358~/atlas');
    const coming = () => container.querySelector('[data-slot="skeleton"]');
    expect(coming()).toBeTruthy();

    act(() =>
      chat.apply({
        entries: [
          line({
            type: 'assistant',
            uuid: 'a1',
            message: {
              role: 'assistant',
              model: 'claude-opus-5-6',
              content: [{ type: 'text', text: 'Fixed.' }],
            },
          }),
        ],
      }),
    );
    expect(beside()).toBe('Claude Code v2.1.358Opus 5.6~/atlas');
    expect(coming()).toBeNull();
  });

  it('asks the host for the turns before its tail as the reader nears it, and draws them when they come', () => {
    // What breaks this: a chat that holds only the conversation's tail
    // showing nothing above it, or moving what the reader is on as it lands.
    vi.useFakeTimers();
    const observer = observeIntersections();
    const chat = new Chat();
    const asked: number[] = [];
    chat.connect(
      () => {},
      (before) => asked.push(before),
    );
    const tail = Array.from({ length: 40 }, (_, i) => turn(i + 51)).flat();
    chat.apply({ reset: true, history: 'end', before: 4096, entries: tail });
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    expect(screen.getByText('Prompt 51')).toBeTruthy();

    observer.reach(screen.getByRole('status', { name: 'sessions.chat.earlier' }));
    act(() => vi.runAllTimers());
    expect(asked).toEqual([4096]);
    expect(screen.queryByText('Prompt 50')).toBeNull();

    // The page lands: nothing moves until the spinner, still in view, is
    // seen again, and then the page is drawn at once.
    act(() =>
      chat.apply({
        older: 'end',
        before: 0,
        entries: Array.from({ length: 50 }, (_, i) => turn(i + 1)).flat(),
      }),
    );
    expect(screen.queryByText('Prompt 50')).toBeNull();
    observer.reach(screen.getByRole('status', { name: 'sessions.chat.earlier' }));
    expect(screen.getByText('Prompt 11')).toBeTruthy();
    expect(screen.queryByText('Prompt 10')).toBeNull();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }, 15_000);

  it('asks again at the top when a reconnect let the page it asked for go', () => {
    // What breaks this: the spinner left as the same element once the
    // reconnect's tail put the chat back to "more on the host", so the
    // observer, which only reports a change, never sees it again and the
    // reader waits at the top for a page that will never come.
    vi.useFakeTimers();
    const observer = observeIntersections();
    const chat = new Chat();
    const asked: number[] = [];
    chat.connect(
      () => {},
      (before) => asked.push(before),
    );
    const tail = Array.from({ length: 40 }, (_, i) => turn(i + 51)).flat();
    chat.apply({ reset: true, history: 'end', before: 4096, entries: tail });
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    const spinner = screen.getByRole('status', { name: 'sessions.chat.earlier' });
    observer.reach(spinner);
    act(() => vi.runAllTimers());
    expect(asked).toEqual([4096]);

    act(() => chat.apply({ reset: true, history: 'end', before: 4096, entries: tail }));
    const again = screen.getByRole('status', { name: 'sessions.chat.earlier' });
    expect(again).not.toBe(spinner);
    observer.reach(again);
    act(() => vi.runAllTimers());
    expect(asked).toEqual([4096, 4096]);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('keeps the turns a reader scrolled up to while new ones arrive, and follows again at the end', () => {
    const chat = new Chat();
    chat.apply({ reset: true, entries: Array.from({ length: 90 }, (_, i) => turn(i + 1)).flat() });
    const { container } = render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    const box = container.querySelector<HTMLElement>('.overflow-y-auto');
    if (!box) throw new Error('no scrolling column');
    // jsdom lays nothing out: a column taller than its box, read from the end, then from the top.
    Object.defineProperty(box, 'scrollHeight', { configurable: true, value: 10_000 });
    Object.defineProperty(box, 'clientHeight', { configurable: true, value: 500 });
    const scrollTo = (top: number) => {
      box.scrollTop = top;
      fireEvent.scroll(box);
    };
    scrollTo(9_500);
    // The reader turns the wheel up: a move up that is theirs.
    fireEvent.wheel(box, { deltaY: -9_500 });
    scrollTo(0);

    act(() => chat.apply({ entries: turn(91) }));
    expect(screen.getByText('Prompt 91')).toBeTruthy();
    expect(screen.getByText('Prompt 51')).toBeTruthy();

    scrollTo(9_500);
    act(() => chat.apply({ entries: turn(92) }));
    expect(screen.queryByText('Prompt 52')).toBeNull();
    expect(screen.getByText('Prompt 53')).toBeTruthy();
  });
});

describe('the work in a turn', () => {
  const call = (id: string, file: string) => ({
    type: 'tool_use',
    id,
    name: 'Read',
    input: { file_path: file },
  });

  it('folds reads into one Explored line naming each file once, which an edit ends', () => {
    const chat = new Chat();
    chat.apply({
      reset: true,
      entries: [
        entry({ type: 'user', uuid: 'u', message: { role: 'user', content: 'Fix it' } }),
        entry({
          type: 'assistant',
          uuid: 'a',
          message: {
            role: 'assistant',
            content: [
              call('t1', 'src/a.ts'),
              { type: 'tool_use', id: 't2', name: 'Grep', input: { pattern: 'cancel' } },
              call('t3', 'src/a.ts'),
              { type: 'tool_use', id: 't4', name: 'Edit', input: { file_path: 'src/a.ts' } },
            ],
          },
        }),
        entry({
          type: 'user',
          uuid: 'r',
          message: {
            role: 'user',
            content: ['t1', 't2', 't3', 't4'].map((id) => ({
              type: 'tool_result',
              tool_use_id: id,
              content: 'ok',
            })),
          },
        }),
        entry({
          type: 'assistant',
          uuid: 'b',
          message: { role: 'assistant', content: [{ type: 'text', text: 'Done.' }] },
        }),
      ],
    });
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    fireEvent.click(screen.getByRole('button', { name: /sessions\.chat\.turn\.worked/ }));
    const explored = screen.getByRole('button', { name: /sessions\.chat\.explored\.title/ });
    expect(explored.textContent).toContain('common.chat.explored.read a.ts');
    expect(explored.textContent).toContain('common.chat.explored.search cancel');
    expect(explored.textContent?.match(/a\.ts/g)).toHaveLength(1);
    // The edit is its own row after the group, not one of its calls.
    expect(screen.getByText('sessions.chat.verb.edit')).toBeTruthy();
    fireEvent.click(explored);
    expect(screen.getAllByText('sessions.chat.verb.read')).toHaveLength(2);
  });

  it('keeps a run of reads folded under Exploring while the agent is still in it', () => {
    const chat = new Chat();
    chat.apply({
      reset: true,
      entries: [
        entry({ type: 'user', uuid: 'u', message: { role: 'user', content: 'Look around' } }),
        entry({
          type: 'assistant',
          uuid: 'a',
          message: {
            role: 'assistant',
            content: [call('t1', 'a.ts'), call('t2', 'b.ts'), call('t3', 'c.ts')],
          },
        }),
        entry({
          type: 'user',
          uuid: 'r',
          message: {
            role: 'user',
            content: [
              { type: 'tool_result', tool_use_id: 't1', content: 'a' },
              { type: 'tool_result', tool_use_id: 't2', content: 'b' },
            ],
          },
        }),
      ],
    });
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    // The two done are one folded line naming them; the one in flight says so under it.
    const summary = screen.getByRole('button', { name: /sessions\.chat\.exploring/ });
    expect(summary.getAttribute('aria-expanded')).toBe('false');
    expect(summary.textContent).toContain('common.chat.explored.read a.ts, b.ts');
    expect(screen.getByText('c.ts')).toBeTruthy();
  });
});

describe('the queue and the context', () => {
  const prompt = entry({
    type: 'user',
    uuid: 'u1',
    message: { role: 'user', content: 'Fix the flaky test' },
  });
  const answer = (uuid: string) =>
    entry({
      type: 'assistant',
      uuid,
      message: {
        role: 'assistant',
        model: 'claude-opus-5-5',
        content: [{ type: 'text', text: 'Fixed.' }],
        usage: { input_tokens: 6, cache_read_input_tokens: 49_000, output_tokens: 994 },
      },
    });

  // What breaks this: a message that waits on the agent's question under the
  // same word as one that waits its turn, so nobody knows an answer lets it go.
  it('says that what is written while the agent asks goes after the answer', () => {
    const chat = new Chat();
    chat.connect(() => {});
    chat.apply({ reset: true, entries: [prompt] });
    act(() => chat.post('Then the tests'));
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    expect(screen.getByText('common.chat.queue.queued')).toBeTruthy();
    act(() => chat.setAsking('open'));
    expect(screen.getByText('common.chat.queue.afterAnswer')).toBeTruthy();
  });

  it('holds what is written while the agent works, to send now, edit or drop', async () => {
    vi.useFakeTimers();
    const chat = new Chat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data));
    chat.apply({ reset: true, entries: [prompt] });
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    const composer = () =>
      screen.getByPlaceholderText('sessions.chat.composer.placeholder{"agent":"Claude Code"}');

    const field = composer();
    for (const words of ['Then run the tests', 'And open a PR']) {
      fireEvent.change(composer(), { target: { value: words } });
      fireEvent.click(screen.getByRole('button', { name: 'sessions.chat.composer.send' }));
      // The field clears once the send settles, a microtask later.
      await act(() => Promise.resolve());
    }
    act(() => vi.runAllTimers());
    expect(typed).toEqual([]);
    // The queue appearing over the field leaves the field where it was, focus and all.
    expect(composer()).toBe(field);
    expect(
      screen.getAllByText(/^(Then run the tests|And open a PR)$/).map((el) => el.textContent),
    ).toEqual(['Then run the tests', 'And open a PR']);

    // Edit takes it back into the field; remove drops it.
    const edits = screen.getAllByRole('button', { name: 'common.chat.queue.edit' });
    fireEvent.click(edits[1] as HTMLElement);
    expect((composer() as HTMLTextAreaElement).value).toBe('And open a PR');
    fireEvent.click(screen.getByRole('button', { name: 'common.chat.queue.sendNow' }));
    act(() => vi.runAllTimers());
    expect(typed).toEqual(['Then run the tests', '\r']);
    expect(screen.queryByRole('button', { name: 'common.chat.queue.remove' })).toBeNull();
    vi.useRealTimers();
  });

  // What breaks this: "Send now", or Enter on the empty field, typing the
  // message into the question the agent asks.
  it('offers no way to send now while the agent asks, and leads to the terminal for it', async () => {
    vi.useFakeTimers();
    const chat = new Chat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data));
    chat.apply({ reset: true, entries: [prompt] });
    render(
      <SessionChat chat={chat} agent="claude-code" readOnly={false} onOpenTerminal={() => {}} />,
    );
    const field = screen.getByPlaceholderText(
      'sessions.chat.composer.placeholder{"agent":"Claude Code"}',
    );
    fireEvent.change(field, { target: { value: 'Then run the tests' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await act(() => Promise.resolve());
    const sendNow = () => screen.queryByRole('button', { name: 'common.chat.queue.sendNow' });
    expect(sendNow()).not.toBeNull();

    act(() => chat.setAsking('open'));
    expect(sendNow()).toBeNull();
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(screen.queryByText(/sessions\.chat\.terminalWait/)).toBeNull();
    act(() => vi.advanceTimersByTime(3500));
    expect(screen.getAllByText(/sessions\.chat\.terminalWait/).length).toBeGreaterThan(0);

    act(() => chat.setAsking(null));
    expect(screen.queryByText(/sessions\.chat\.terminalWait/)).toBeNull();
    expect(sendNow()).not.toBeNull();
    expect(typed.filter((data) => data !== '\u001b')).toEqual([]);
    vi.useRealTimers();
  });

  it('sends the first queued message now on Enter in the empty field', async () => {
    // What breaks this: Enter on the empty field stopping the turn (Stop's
    // job) while a message waits, so "Enter twice" interrupts the agent.
    vi.useFakeTimers();
    const chat = new Chat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data));
    chat.apply({ reset: true, entries: [prompt] });
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    const field = screen.getByPlaceholderText(
      'sessions.chat.composer.placeholder{"agent":"Claude Code"}',
    );

    for (const words of ['Then run the tests', 'And open a PR']) {
      fireEvent.change(field, { target: { value: words } });
      fireEvent.keyDown(field, { key: 'Enter' });
      await act(() => Promise.resolve());
    }
    expect(typed).toEqual([]);

    fireEvent.keyDown(field, { key: 'Enter' });
    act(() => vi.runAllTimers());
    expect(typed).toEqual(['Then run the tests', '\r']);
    expect(screen.getByText('And open a PR')).toBeTruthy();
    // Out of the queue, and drawn as on its way until the agent takes it.
    expect(chat.snapshot().queued.map((held) => held.text)).toEqual(['And open a PR']);
    expect(screen.getByText('Then run the tests').closest('[aria-busy]')).toBeTruthy();
    vi.useRealTimers();
  });

  it('shows how full the context is, and opens to it and the plan’s limits, compacting on asking', () => {
    vi.useFakeTimers();
    const chat = new Chat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data));
    chat.apply({ reset: true, entries: [prompt, answer('a1')] });
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    // Counted off the transcript until the status line says otherwise.
    const meter = screen.getByRole('button', { name: /common\.chat\.usage\.open/ });
    expect(meter.getAttribute('aria-label')).toContain('"percent":25');

    act(() =>
      chat.apply({
        entries: [
          JSON.stringify({
            type: 'oppenheimer.status',
            context_window: { used_percentage: 32, context_window_size: 200_000 },
            rate_limits: {
              five_hour: { used_percentage: 84, resets_at: 1_793_040_000 },
              seven_day: { used_percentage: 41 },
            },
          }),
        ],
      }),
    );
    expect(meter.getAttribute('aria-label')).toContain('"percent":32');
    fireEvent.click(meter);
    expect(screen.getByText('common.chat.usage.plan')).toBeTruthy();
    expect(screen.getByText('common.chat.usage.fiveHour')).toBeTruthy();
    expect(screen.getByText('84%')).toBeTruthy();
    expect(screen.getByText('41%')).toBeTruthy();
    expect(screen.getByText(/"used":"64K","window":"200K"/)).toBeTruthy();
    // Nothing is typed until Compact is asked for.
    act(() => vi.runAllTimers());
    expect(typed).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'common.chat.usage.compact' }));
    act(() => vi.runAllTimers());
    expect(typed).toEqual(['/compact', '\r']);
    vi.useRealTimers();
  });

  it('says that Compact was not sent while there is no terminal to type it into', () => {
    const chat = new Chat();
    chat.apply({ reset: true, entries: [prompt, answer('a1')] });
    render(
      <SessionChat
        chat={chat}
        agent="claude-code"
        readOnly={false}
        attach={{ sessionId: 's-down', files: createFileHandOff(), unsent: createUnsentFiles() }}
        isDown
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /common\.chat\.usage\.open/ }));
    fireEvent.click(screen.getByRole('button', { name: 'common.chat.usage.compact' }));
    expect(screen.getByText('sessions.chat.loading.sendLater')).toBeTruthy();
  });

  // An OpenCode session's lines come from the host in the transcript's shape,
  // the model being whichever OpenCode ran. The composer names OpenCode, and
  // a model whose window the chat cannot know gets no meter at all.
  // Regression: an OpenCode chat signed "Claude Code", or a GPT turn's
  // tokens measured against a Claude window.
  it('names OpenCode on its chat, and measures no window it cannot know', () => {
    const chat = new Chat();
    chat.apply({
      reset: true,
      entries: [
        prompt,
        JSON.stringify({
          type: 'assistant',
          uuid: 'prt-1',
          message: {
            role: 'assistant',
            model: 'gpt-6.1-sol',
            content: [{ type: 'text', text: 'Done.' }],
            usage: { input_tokens: 50_000, output_tokens: 10 },
          },
        }),
      ],
    });
    render(<SessionChat chat={chat} agent="opencode" readOnly={false} />);
    expect(
      screen.getByPlaceholderText('sessions.chat.composer.placeholder{"agent":"OpenCode"}'),
    ).toBeTruthy();
    expect(screen.getByText('OpenCode')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /common\.chat\.usage\.open/ })).toBeNull();
  });

  it('shows no meter until the host sends the counts', () => {
    const chat = new Chat();
    chat.apply({ reset: true, entries: [prompt] });
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    expect(screen.queryByRole('button', { name: /common\.chat\.usage\.open/ })).toBeNull();
  });
});

describe('subagents', () => {
  const at = (seconds: number) => new Date(Date.UTC(2026, 10, 6, 9, 0, seconds)).toISOString();
  const agentCall = (id: string, description: string) =>
    entry({
      type: 'assistant',
      uuid: `a-${id}`,
      timestamp: at(1),
      message: {
        role: 'assistant',
        content: [
          { type: 'tool_use', id, name: 'Agent', input: { description, subagent_type: 'Explore' } },
        ],
      },
    });

  // Regression: a turn that launched subagents said "Ran 2 subagents" and
  // nothing else until they had all ended; the terminal's footer listed each
  // with what it was doing.
  it('lists each subagent a turn started, what it is doing, and opens to its work', () => {
    const chat = new Chat();
    render(<SessionChat chat={chat} agent="claude-code" readOnly />);
    act(() =>
      chat.apply({
        reset: true,
        history: 'end',
        entries: [
          entry({
            type: 'user',
            uuid: 'u1',
            timestamp: at(0),
            message: { role: 'user', content: 'Find the picker' },
          }),
          agentCall('toolu_a', 'Read the collector'),
          agentCall('toolu_b', 'Fix the table'),
        ],
      }),
    );
    act(() =>
      chat.apply({
        entries: [
          entry({
            type: 'assistant',
            uuid: 's1',
            timestamp: at(2),
            isSidechain: true,
            agentId: 'ag-a',
            message: {
              role: 'assistant',
              content: [
                {
                  type: 'tool_use',
                  id: 'toolu_grep',
                  name: 'Grep',
                  input: { pattern: 'Collector' },
                },
              ],
            },
          }),
          entry({
            type: 'oppenheimer.subagent',
            id: 'ag-a',
            parentToolUseId: 'toolu_a',
            agentType: 'Explore',
            state: 'running',
          }),
          entry({
            type: 'oppenheimer.subagent',
            id: 'ag-b',
            parentToolUseId: 'toolu_b',
            agentType: 'Explore',
            state: 'failed',
          }),
        ],
      }),
    );

    expect(
      screen.getByText(
        'sessions.chat.subagents.count{"count":2} · sessions.chat.subagents.running{"count":1} · sessions.chat.subagents.failed{"count":1}',
      ),
    ).toBeTruthy();
    const running = screen.getByText('Read the collector').closest('[data-slot="subagent-row"]');
    expect(running?.getAttribute('data-state')).toBe('running');
    // What it is doing now, on its line.
    expect(running?.textContent).toContain('sessions.chat.verbLive.search');
    expect(running?.textContent).toContain('Collector');
    expect(
      screen.getByText('Fix the table').closest('[data-slot="subagent-row"]')?.textContent,
    ).toContain('sessions.chat.subagents.state.failed');

    // Its own call, once in its row's activity; opened, once more as its work.
    const fold = screen.getByText('Read the collector').closest('[data-slot="subagent-fold"]');
    const mentions = () => fold?.textContent?.split('Collector').length ?? 0;
    const closed = mentions();
    fireEvent.click(screen.getByText('Read the collector'));
    expect(mentions()).toBe(closed + 1);
  });
});

describe('find in the chat', () => {
  /** A turn whose first words are folded once it settles: a reply, a call, then the answer. */
  const folded = (n: number, before: string) => [
    entry({ type: 'user', uuid: `u${n}`, message: { role: 'user', content: `Prompt ${n}` } }),
    entry({
      type: 'assistant',
      uuid: `a${n}`,
      message: {
        role: 'assistant',
        content: [
          { type: 'text', text: before },
          { type: 'tool_use', id: `t${n}`, name: 'Bash', input: { command: 'ls' } },
        ],
      },
    }),
    entry({
      type: 'user',
      uuid: `r${n}`,
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: `t${n}`, content: 'ok' }],
      },
    }),
    entry({
      type: 'assistant',
      uuid: `b${n}`,
      message: { role: 'assistant', content: [{ type: 'text', text: `Answer ${n}` }] },
    }),
  ];

  beforeAll(() => {
    // jsdom lays nothing out: no rectangle to land a match by, nothing to scroll.
    Range.prototype.getBoundingClientRect ??= () => new DOMRect();
    Element.prototype.scrollBy ??= () => {};
  });

  // Regressions: a match in a turn the chat has not drawn (past its latest
  // forty) or in the words a settled turn folded away was counted and never
  // shown, and Ctrl+F opened the browser's find, which sees neither.
  it('opens on Ctrl+F, and draws and opens the turn its match is in', () => {
    vi.useFakeTimers();
    const chat = new Chat();
    const entries = [
      ...folded(1, 'Opened pull request 58'),
      ...Array.from({ length: 60 }, (_, i) => folded(i + 2, `Step ${i + 2}`)).flat(),
    ];
    chat.apply({ reset: true, entries });
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    expect(screen.queryByText('Prompt 1')).toBeNull();

    const composer = screen.getByRole('textbox');
    const opened = fireEvent.keyDown(composer, { key: 'f', ctrlKey: true });
    expect(opened).toBe(false);
    const field = screen.getByRole('textbox', { name: 'sessions.chat.find.label' });
    fireEvent.change(field, { target: { value: 'PULL request' } });
    act(() => vi.advanceTimersByTime(200));

    expect(screen.getByText('sessions.chat.find.count{"current":1,"total":1}')).toBeTruthy();
    expect(screen.getByText('Prompt 1')).toBeTruthy();
    expect(screen.getByText('Opened pull request 58')).toBeTruthy();

    fireEvent.change(field, { target: { value: 'nowhere' } });
    act(() => vi.advanceTimersByTime(200));
    expect(screen.getByText('sessions.chat.find.none')).toBeTruthy();

    fireEvent.keyDown(field, { key: 'Escape' });
    expect(screen.queryByRole('textbox', { name: 'sessions.chat.find.label' })).toBeNull();
  });

  // Regression: a letter that lowercases to two (Turkish İ) moved every
  // offset after it, and the range set past its text threw in the layout
  // effect, taking the chat down.
  it('lands on a match after a letter that lowercases longer', () => {
    vi.useFakeTimers();
    const chat = new Chat();
    chat.apply({
      reset: true,
      entries: [
        entry({ type: 'user', uuid: 'u', message: { role: 'user', content: 'İstanbul test' } }),
      ],
    });
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'f', ctrlKey: true });
    const field = screen.getByRole('textbox', { name: 'sessions.chat.find.label' });
    fireEvent.change(field, { target: { value: 'test' } });
    act(() => vi.advanceTimersByTime(200));
    expect(screen.getByText('sessions.chat.find.count{"current":1,"total":1}')).toBeTruthy();
  });
});

describe('the / menu', () => {
  function renderOnHost(
    commands?: { name: string; kind: 'skill' | 'command'; description?: string }[],
  ) {
    const chat = new Chat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data));
    act(() => chat.apply({ reset: true, history: 'end', entries: [], commands }));
    render(
      <SessionChat
        chat={chat}
        agent="claude-code"
        readOnly={false}
        attach={{
          sessionId: 's1',
          files: createFileHandOff(),
          unsent: createUnsentFiles(),
        }}
      />,
    );
    const field = screen.getByPlaceholderText(
      'sessions.chat.composer.placeholder{"agent":"Claude Code"}',
    ) as HTMLTextAreaElement;
    return { field, typed };
  }

  // What breaks this: the project's skills missing from the menu, or Enter
  // sending a half-typed command to the agent instead of completing it.
  it("offers the project's skills ahead of Claude Code's commands, and Enter completes the one highlighted", () => {
    const { field, typed } = renderOnHost([
      { name: 'recap', kind: 'skill', description: 'Close the task' },
      { name: 'review', kind: 'command', description: 'Shadowed by the built-in' },
    ]);
    fireEvent.input(field, { target: { value: '/re' } });

    const menu = screen.getByRole('listbox', { name: 'sessions.chat.slash.menu' });
    expect(menu.textContent).toContain('/review');
    expect(menu.textContent).toContain('/recap');
    expect(menu.textContent).toContain('Close the task');
    expect(menu.textContent).not.toContain('Shadowed by the built-in');

    // The project's come first: they are what the person cannot type from memory.
    expect(menu.textContent?.indexOf('/recap')).toBeLessThan(
      menu.textContent?.indexOf('/review') ?? 0,
    );
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    fireEvent.keyDown(field, { key: 'ArrowUp' });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(field.value).toBe('/recap ');
    expect(typed).toEqual([]);
    expect(screen.queryByRole('listbox', { name: 'sessions.chat.slash.menu' })).toBeNull();
  });

  it("offers Claude Code's commands from a host that names no project commands, and Escape closes it", () => {
    const { field } = renderOnHost();
    fireEvent.input(field, { target: { value: '/' } });
    expect(screen.getByRole('listbox', { name: 'sessions.chat.slash.menu' }).textContent).toContain(
      '/compact',
    );
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(screen.queryByRole('listbox', { name: 'sessions.chat.slash.menu' })).toBeNull();
  });

  // What breaks this: Enter that confirms an IME's composition picking a command instead.
  it('leaves Enter to an IME that is composing', () => {
    const { field } = renderOnHost([{ name: 'recap', kind: 'skill' }]);
    fireEvent.input(field, { target: { value: '/' } });
    fireEvent.keyDown(field, { key: 'Enter', isComposing: true });
    expect(field.value).toBe('/');
    expect(screen.getByRole('listbox', { name: 'sessions.chat.slash.menu' })).toBeTruthy();
  });

  // What breaks this: a skill named mid-sentence opening nothing, a built-in
  // offered where it would not run, or Enter on a message that ends in a path
  // (`logs in /tmp`) rewriting it instead of sending.
  it("opens mid-sentence on the project's skills alone: Tab picks there, Enter still sends", () => {
    const { field, typed } = renderOnHost([{ name: 'recap', kind: 'skill' }]);
    fireEvent.input(field, { target: { value: 'then /re' } });
    const menu = screen.getByRole('listbox', { name: 'sessions.chat.slash.menu' });
    expect(menu.textContent).toContain('/recap');
    expect(menu.textContent).not.toContain('/review');
    fireEvent.keyDown(field, { key: 'Tab' });
    expect(field.value).toBe('then /recap ');
    expect(typed).toEqual([]);

    fireEvent.input(field, { target: { value: 'logs in /re' } });
    expect(screen.getByRole('listbox', { name: 'sessions.chat.slash.menu' })).toBeTruthy();
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(typed.join('')).toContain('logs in /re');
  });
});

describe("the agent's suggestion", () => {
  // What breaks this: the suggestion Claude Code shows in its own box never
  // reaching the chat, or Tab doing nothing with it there.
  it('stands in the empty field, and Tab takes it into the draft without sending it', () => {
    const chat = new Chat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data));
    act(() =>
      chat.apply({
        reset: true,
        history: 'end',
        entries: [
          entry({ type: 'user', uuid: 'u1', message: { role: 'user', content: 'Write a poem' } }),
          entry({
            type: 'assistant',
            uuid: 'a1',
            message: { role: 'assistant', content: [{ type: 'text', text: 'Here it is.' }] },
          }),
        ],
      }),
    );
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    act(() => chat.setSuggestion('save it to a file'));

    const field = screen.getByPlaceholderText(
      'sessions.chat.composer.suggestion{"suggestion":"save it to a file"}',
    ) as HTMLTextAreaElement;
    fireEvent.keyDown(field, { key: 'Tab' });
    expect(field.value).toBe('save it to a file');
    expect(typed).toEqual([]);
  });

  // What breaks this: Tab in an image opened from the composer, whose keys
  // reach it through React's tree, filling the draft behind the viewer.
  it('leaves Tab to move focus in an image opened from the composer', () => {
    URL.createObjectURL = vi.fn(() => 'blob:a.png');
    URL.revokeObjectURL = vi.fn();
    const chat = new Chat();
    chat.connect(vi.fn());
    act(() =>
      chat.apply({
        reset: true,
        history: 'end',
        entries: [
          entry({ type: 'user', uuid: 'u1', message: { role: 'user', content: 'Write a poem' } }),
          entry({
            type: 'assistant',
            uuid: 'a1',
            message: { role: 'assistant', content: [{ type: 'text', text: 'Here it is.' }] },
          }),
        ],
      }),
    );
    const files = createFileHandOff();
    render(
      <SessionChat
        chat={chat}
        agent="claude-code"
        readOnly={false}
        attach={{
          sessionId: 's1',
          files,
          unsent: createUnsentFiles(),
        }}
      />,
    );
    act(() => chat.setSuggestion('save it to a file'));
    const field = screen.getByPlaceholderText(
      'sessions.chat.composer.suggestion{"suggestion":"save it to a file"}',
    ) as HTMLTextAreaElement;
    act(() => files.deliver([new File(['x'], 'a.png', { type: 'image/png' })]));
    fireEvent.click(
      screen.getByRole('button', { name: 'common.chat.images.open{"name":"a.png"}' }),
    );
    const close = within(screen.getByRole('dialog')).getByRole('button', { name: 'common.close' });
    // `fireEvent` answers false when the key was prevented.
    expect(fireEvent.keyDown(close, { key: 'Tab' })).toBe(true);
    expect(field.value).toBe('');
  });

  // What breaks this: Claude Code's own placeholder on a fresh session, which
  // Tab does not take there, offered as a prediction.
  it('offers nothing before the first turn has finished', () => {
    const chat = new Chat();
    act(() => chat.apply({ reset: true, history: 'end', entries: [] }));
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    act(() => chat.setSuggestion('save it to a file'));
    expect(
      screen.queryByPlaceholderText(
        'sessions.chat.composer.suggestion{"suggestion":"save it to a file"}',
      ),
    ).toBeNull();
  });

  // What breaks this: Tab overwriting what the person was writing.
  it('leaves Tab alone once the person has written something', () => {
    const chat = new Chat();
    act(() =>
      chat.apply({
        reset: true,
        history: 'end',
        entries: [
          entry({ type: 'user', uuid: 'u1', message: { role: 'user', content: 'Write a poem' } }),
          entry({
            type: 'assistant',
            uuid: 'a1',
            message: { role: 'assistant', content: [{ type: 'text', text: 'Here it is.' }] },
          }),
        ],
      }),
    );
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    act(() => chat.setSuggestion('save it to a file'));
    const field = screen.getByRole('textbox') as HTMLTextAreaElement;
    fireEvent.change(field, { target: { value: 'something else' } });
    fireEvent.keyDown(field, { key: 'Tab' });
    expect(field.value).toBe('something else');
  });
});

describe('feedback the agent drafted', () => {
  const draft: ChatFeedbackDraft = {
    kind: 'Bug report',
    title: 'Took write actions after "View only"',
    details: ['- What happened: wrote after the user said view only.'],
    note: null,
    actions: [
      { action: 'review', kind: 'review', key: '1', opensTerminal: true },
      { action: 'send', kind: 'send', key: '2', opensTerminal: false },
      { action: 'dismiss', kind: 'dismiss', key: '0', opensTerminal: false },
    ],
    promptHoldsText: false,
    more: 0,
  };

  function renderWithDraft() {
    const chat = new Chat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data));
    const openTerminal = vi.fn();
    render(
      <SessionChat
        chat={chat}
        agent="claude-code"
        readOnly={false}
        attach={{
          sessionId: 's1',
          files: createFileHandOff(),
          unsent: createUnsentFiles(),
        }}
        onOpenTerminal={openTerminal}
      />,
    );
    return { chat, typed, openTerminal };
  }

  // What breaks this: the draft shown only on the terminal's card, so a
  // reader in the chat never learns it is there or how to answer it.
  it("shows the draft over the composer, each pill typing the card's key", () => {
    const { chat, typed, openTerminal } = renderWithDraft();
    act(() => chat.setFeedback(draft));
    expect(screen.getByText('Bug report')).toBeTruthy();
    expect(screen.getByText(draft.details[0] ?? '')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'sessions.chat.feedback.send' }));
    expect(typed).toEqual(['2']);
    expect(openTerminal).not.toHaveBeenCalled();

    act(() =>
      chat.setFeedback({
        ...draft,
        note: 'Send without reviewing (full draft + env, no transcript)?',
        actions: [
          { action: 'send', kind: 'send', key: '2', opensTerminal: false },
          { action: 'back', kind: 'back', key: '\u001b', opensTerminal: false },
        ],
      }),
    );
    expect(
      screen.getByText('Send without reviewing (full draft + env, no transcript)?'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'sessions.chat.feedback.back' }));
    expect(typed).toEqual(['2', '\u001b']);

    act(() => chat.setFeedback(null));
    expect(screen.queryByText('Bug report')).toBeNull();
  });

  // What breaks this: Review opening Claude Code's editor out of sight, in a
  // terminal the reader is not looking at.
  it('switches to the terminal on Review, where its editor opens', () => {
    const { chat, typed, openTerminal } = renderWithDraft();
    act(() => chat.setFeedback(draft));
    fireEvent.click(screen.getByRole('button', { name: 'sessions.chat.feedback.review' }));
    expect(typed).toEqual(['1']);
    expect(openTerminal).toHaveBeenCalledOnce();
  });

  it('offers no key while the terminal prompt holds text, and says why', () => {
    const { chat } = renderWithDraft();
    act(() => chat.setFeedback({ ...draft, actions: [], promptHoldsText: true }));
    expect(screen.getByText('sessions.chat.feedback.clearPrompt')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'sessions.chat.feedback.send' })).toBeNull();
  });
});
describe('permissions the agent waits on', () => {
  const claude = permissionPromptOf('claude-code');
  const prompt = entry({
    type: 'user',
    uuid: 'u1',
    message: { role: 'user', content: 'Clean the build' },
  });
  const call = entry({
    type: 'assistant',
    uuid: 'a1',
    message: {
      role: 'assistant',
      content: [
        {
          type: 'tool_use',
          id: 't1',
          name: 'Bash',
          input: { command: 'rm -rf dist', description: 'Remove the build output' },
        },
      ],
    },
  });
  // Claude Code 2.1.331's dialog for it, as `tmux capture-pane` shows it.
  const dialog = [
    '─'.repeat(80),
    ' Bash command',
    '',
    ' Remove the build output',
    '╌'.repeat(80),
    ' rm -rf dist',
    '╌'.repeat(80),
    ' Do you want to proceed?',
    ' ❯ 1. Yes',
    "   2. Yes, and don't ask again for rm commands in /home/runner/app",
    '   3. Yes, and switch to auto mode · auto mode handles these prompts for you',
    '   4. No',
    '',
    ' Esc to cancel · Tab to amend',
  ];

  // What breaks this: Escape doing nothing on a dialog whose one refusal lets
  // the agent go on, with the card's foot saying that it denies.
  it('is refused by Escape where the agent goes on after it too', () => {
    vi.useFakeTimers();
    const chat = new Chat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data));
    chat.apply({ reset: true, entries: [prompt, call] });
    const zcode = permissionPromptOf('zcode');
    if (!zcode) throw new Error('ZCode reads a permission dialog');
    const inside = [
      ' Remove the build output',
      ' rm -rf dist',
      '   Allow once',
      '   Always allow in this project',
      ' > Deny',
      ' Up/Down choose, Enter confirms, Esc denies',
    ];
    const box = [
      ` ┌─Approval required: Bash${'─'.repeat(35)}┐`,
      ...inside.map((row) => ` │${row.padEnd(60)}│`),
      ` └${'─'.repeat(60)}┘`,
    ];
    chat.setPermission(readPermissionPrompt(zcode, box));
    render(<SessionChat chat={chat} agent="zcode" readOnly={false} />);
    fireEvent.keyDown(screen.getByRole('button', { name: /allowOnce/ }), { key: 'Escape' });
    act(() => vi.runAllTimers());
    expect(typed).toEqual(['\u001b']);
    expect(screen.getByText(/permission\.declined/)).toBeTruthy();
  });

  function waiting(clear?: { keys: string; settleMs: number }) {
    vi.useFakeTimers();
    const chat = new Chat();
    const typed: string[] = [];
    chat.connect((data) => typed.push(data), undefined, { clear });
    chat.apply({ reset: true, entries: [prompt, call] });
    if (!claude) throw new Error('Claude Code reads a permission dialog');
    chat.setPermission(readPermissionPrompt(claude, dialog));
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    return { chat, typed };
  }

  // What breaks this: "Allowed" over a command nothing allowed yet, or for good
  // when a draft in the terminal keeps the dialog closed.
  it('says it is answering until the dialog opens, and asks again when it does not', () => {
    const { chat, typed } = waiting({ keys: 'CLEAR', settleMs: 10 });
    act(() => chat.setAsking('held'));
    const allow = () => screen.getByRole('button', { name: /allowOnce/ });
    fireEvent.click(allow());
    expect(screen.getByText('sessions.chat.permission.opening')).toBeTruthy();
    // The notice leaves before the dialog is drawn: still nothing is allowed.
    act(() => chat.setAsking(null));
    expect(screen.getByText('sessions.chat.permission.opening')).toBeTruthy();
    expect(screen.queryByText(/permission\.allowed/)).toBeNull();
    act(() => chat.setAsking('held'));
    act(() => vi.advanceTimersByTime(9000));
    expect(screen.queryByText('sessions.chat.permission.opening')).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('sessions.chat.question.closed');

    typed.length = 0;
    fireEvent.click(allow());
    act(() => chat.setAsking('open'));
    act(() => vi.advanceTimersByTime(100));
    expect(typed).toEqual(['CLEAR', '1']);
    expect(screen.getByText(/permission\.allowed/)).toBeTruthy();
    vi.useRealTimers();
  });

  it('says that a refusal with a note is on its way too', () => {
    const { chat } = waiting({ keys: 'CLEAR', settleMs: 10 });
    act(() => chat.setAsking('held'));
    fireEvent.click(screen.getByRole('button', { name: 'sessions.chat.permission.withNote' }));
    fireEvent.change(screen.getByRole('textbox', { name: /permission\.noteLabel/ }), {
      target: { value: 'Keep it' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'sessions.chat.permission.sendNote' }));
    expect(screen.getByText('sessions.chat.permission.opening')).toBeTruthy();
    act(() => vi.advanceTimersByTime(9000));
    // It never went: the note is still there to send.
    expect(screen.getByDisplayValue('Keep it')).toBeTruthy();
  });

  it('allows nothing while no terminal is there to type it', () => {
    const chat = new Chat();
    chat.apply({ reset: true, entries: [prompt, call] });
    if (!claude) throw new Error('Claude Code reads a permission dialog');
    chat.setPermission(readPermissionPrompt(claude, dialog));
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    const allow = screen.getByRole('button', { name: /allowOnce/ });
    fireEvent.click(allow);
    expect(screen.queryByText(/permission\.allowed/)).toBeNull();
    expect((allow as HTMLButtonElement).disabled).toBe(false);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // What breaks this: the chat says only that the agent waits, and the
  // person has to switch to the terminal to read and answer the dialog.
  it('takes the composer’s place with the command, and its number keys answer as in the terminal', () => {
    const { typed } = waiting();
    expect(
      screen
        .getByPlaceholderText('sessions.chat.composer.placeholder{"agent":"Claude Code"}')
        .closest('[hidden]'),
    ).not.toBeNull();
    const card = document.querySelector<HTMLElement>('[data-slot="approval-panel"]');
    if (!card) throw new Error('the card is drawn');
    expect(screen.getByRole('group', { name: 'sessions.chat.permission.command' })).toBe(card);
    expect(within(card).getByText('sessions.chat.permission.command')).toBeTruthy();
    expect(within(card).getByText('Remove the build output')).toBeTruthy();
    expect(card.querySelector('[data-slot="approval-command"]')?.textContent).toBe('rm -rf dist');
    // A recursive delete is worth a second look, and the card still says what the keys do.
    // It comes before the command, which may be long enough to push it out of sight.
    const caution = within(card).getByText('sessions.chat.permission.caution');
    const command = card.querySelector('[data-slot="approval-command"]') as Element;
    expect(caution.compareDocumentPosition(command)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(within(card).getByText(/sessions\.chat\.permission\.keys/)).toBeTruthy();
    expect(within(card).getByText('Bash')).toBeTruthy();
    // Each row shows the number that picks it.
    const keys = within(card).getAllByRole('button', { name: /permission\.(allow|always|deny)/i });
    expect(keys.map((row) => row.getAttribute('aria-keyshortcuts'))).toEqual(['1', '2', '3']);
    // Switching the whole session to auto mode is the terminal's, not a row here.
    expect(screen.queryByText(/auto mode/)).toBeNull();
    const allow = screen.getByRole('button', { name: /sessions\.chat\.permission\.allowOnce/ });
    expect(document.activeElement).toBe(allow);
    fireEvent.keyDown(allow, { key: '2' });
    act(() => vi.runAllTimers());
    expect(typed).toEqual(['2']);
  });

  // What breaks this: the question's card hides the dialog that is up, and its
  // answer allows a command the person was never shown.
  it('comes before a question asked in the same breath, which follows it', () => {
    const { chat } = waiting();
    const question = entry({
      type: 'assistant',
      uuid: 'a2',
      message: {
        role: 'assistant',
        content: [
          {
            type: 'tool_use',
            id: 't2',
            name: 'AskUserQuestion',
            input: {
              questions: [{ question: 'Which?', options: [{ label: 'A' }, { label: 'B' }] }],
            },
          },
        ],
      },
    });
    act(() => chat.apply({ entries: [question] }));
    expect(screen.getByRole('button', { name: /allowOnce/ })).toBeTruthy();
    expect(screen.queryByText('common.chat.question.submit{"count":1}')).toBeNull();
    act(() => chat.setPermission(null));
    expect(screen.queryByRole('button', { name: /allowOnce/ })).toBeNull();
    expect(screen.getByText('common.chat.question.submit{"count":1}')).toBeTruthy();
  });

  // What breaks this: a question's letters read on this card too, so the first
  // letter of a message allows a command.
  it('takes no letter for a row, and no browser shortcut', () => {
    const { typed } = waiting();
    const allow = screen.getByRole('button', { name: /allowOnce/ });
    fireEvent.keyDown(allow, { key: 'a' });
    fireEvent.keyDown(allow, { key: '1', ctrlKey: true });
    act(() => vi.runAllTimers());
    expect(typed).toEqual([]);
  });

  it('denies with Escape, the option the agent numbers last', () => {
    const { typed } = waiting();
    fireEvent.keyDown(screen.getByRole('button', { name: /allowOnce/ }), { key: 'Escape' });
    act(() => vi.runAllTimers());
    expect(typed).toEqual(['4']);
  });

  // What breaks this: the note typed as keys into the dialog's options, or
  // a refusal sent without the words the person wrote for it.
  it('denies with a note, typed into the field the agent opens on No', () => {
    const { typed } = waiting();
    fireEvent.click(screen.getByRole('button', { name: 'sessions.chat.permission.withNote' }));
    const note = screen.getByLabelText(/sessions\.chat\.permission\.noteLabel/);
    // The note is for the refusal, so its row is the one marked while it is written.
    const marked = screen.getAllByRole('button', { pressed: true });
    expect(marked.map((row) => row.textContent)).toEqual([
      expect.stringContaining('sessions.chat.permission.denyHint'),
    ]);
    fireEvent.change(note, { target: { value: 'Only remove dist/cache' } });
    fireEvent.keyDown(note, { key: 'Enter' });
    act(() => vi.runAllTimers());
    const down = '\u001b[B';
    expect(typed).toEqual([down, down, down, '\t', 'Only remove dist/cache', '\r']);
  });

  // What breaks this: a caution under every command, which nobody reads by the
  // third; or a dialog the transcript has not named yet that says no tool.
  it('says who asks before the call is known, and cautions only over what can lose work', () => {
    if (!claude) throw new Error('Claude Code reads a permission dialog');
    const chat = new Chat();
    chat.connect(() => {});
    chat.apply({ reset: true, entries: [prompt] });
    const listing = dialog.map((line) => line.replace('rm -rf dist', 'ls dist'));
    act(() => chat.setPermission(readPermissionPrompt(claude, listing)));
    render(<SessionChat chat={chat} agent="claude-code" readOnly={false} />);
    expect(screen.getByText('Bash command')).toBeTruthy();
    expect(screen.queryByText('sessions.chat.permission.caution')).toBeNull();
    act(() => chat.setPermission(readPermissionPrompt(claude, dialog)));
    expect(screen.getByText('sessions.chat.permission.caution')).toBeTruthy();
  });

  // What breaks this: a key pressed on the note's own buttons answering the
  // dialog, so Back's Enter or a stray 1 allows what is being refused.
  it('answers nothing while the note is written, and goes back to Deny without it', () => {
    const { typed } = waiting();
    const allow = screen.getByRole('button', { name: /allowOnce/ });
    fireEvent.click(screen.getByRole('button', { name: 'sessions.chat.permission.withNote' }));
    const back = screen.getByRole('button', { name: 'sessions.chat.permission.back' });
    fireEvent.keyDown(back, { key: '1' });
    fireEvent.keyDown(back, { key: 'Escape' });
    fireEvent.click(allow);
    act(() => vi.runAllTimers());
    expect(typed).toEqual([]);
    fireEvent.click(back);
    expect(screen.queryAllByRole('button', { pressed: true })).toEqual([]);
    expect(document.activeElement?.textContent).toContain('sessions.chat.permission.denyHint');
  });

  it('holds the answer on the card, then gives the composer back once the call has its result', () => {
    const { chat, typed } = waiting();
    expect(screen.queryAllByRole('button', { pressed: true })).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: /alwaysAllow/ }));
    const typedOnce = [...typed];
    act(() => chat.setPermission(null));
    expect(screen.getByText(/sessions\.chat\.permission\.allowed/)).toBeTruthy();
    // The row that was pressed is the one marked, and no key answers again.
    const marked = screen.getByRole('button', { pressed: true });
    expect(marked.textContent).toContain('sessions.chat.permission.alwaysAllow');
    fireEvent.keyDown(marked, { key: '1' });
    fireEvent.keyDown(marked, { key: 'Escape' });
    expect(typed).toEqual(typedOnce);
    act(() =>
      chat.apply({
        entries: [
          entry({
            type: 'user',
            uuid: 'r1',
            message: {
              role: 'user',
              content: [{ type: 'tool_result', tool_use_id: 't1', content: '' }],
            },
          }),
        ],
      }),
    );
    expect(screen.queryByText(/sessions\.chat\.permission\.allowed/)).toBeNull();
    expect(
      screen
        .getByPlaceholderText('sessions.chat.composer.placeholder{"agent":"Claude Code"}')
        .closest('[hidden]'),
    ).toBeNull();
  });
  // What breaks this: the agent runs the same command again, its dialog's words
  // are the same, and the card shows it as already allowed, so nothing in the
  // chat can answer it and the agent waits on the terminal.
  it('asks again when the same command asks again', () => {
    const { chat, typed } = waiting();
    fireEvent.click(screen.getByRole('button', { name: /allowOnce/ }));
    act(() => vi.runAllTimers());
    act(() => chat.setPermission(null));
    const result = (uuid: string, id: string) =>
      entry({
        type: 'user',
        uuid,
        message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: '' }] },
      });
    act(() => chat.apply({ entries: [result('r1', 't1')] }));
    act(() => vi.runAllTimers());
    const again = entry({
      type: 'assistant',
      uuid: 'a2',
      message: {
        role: 'assistant',
        content: [
          {
            type: 'tool_use',
            id: 't2',
            name: 'Bash',
            input: { command: 'rm -rf dist', description: 'Remove the build output' },
          },
        ],
      },
    });
    act(() => chat.apply({ entries: [again] }));
    act(() => vi.runAllTimers());
    act(() =>
      chat.setPermission(readPermissionPrompt(claude as NonNullable<typeof claude>, dialog)),
    );
    act(() => vi.runAllTimers());
    expect(screen.queryByText(/sessions\.chat\.permission\.allowed/)).toBeNull();
    typed.length = 0;
    fireEvent.click(screen.getByRole('button', { name: /allowOnce/ }));
    act(() => vi.runAllTimers());
    expect(typed).toEqual(['1']);
  });
});
