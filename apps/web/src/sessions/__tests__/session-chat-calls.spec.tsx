import { SessionChat as Chat } from '@oppenheimer/frontend-consumer';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResizeObserverStub } from '@/__tests__/support/resize-observer';
import { SessionChat } from '../session-chat/session-chat';

/**
 * How the calls of a session's turn end up on their lines. What breaks this:
 * a search that does not say how many pages it found, or loses their links;
 * a page named by its protocol; a subagent whose answer is only its first
 * line, or whose failure hides why; the row of subagents left open over the
 * reply once the last one has ended.
 */

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useVoiceDictation: () => ({ available: false, transcribe: vi.fn() }),
  usePasteSessionFile: () => ({ mutateAsync: vi.fn() }),
}));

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
  Element.prototype.scrollTo ??= () => {};
});
afterEach(cleanup);

const at = (seconds: number) => new Date(Date.UTC(2026, 10, 6, 9, 0, seconds)).toISOString();

const prompt = JSON.stringify({
  type: 'user',
  uuid: 'u',
  timestamp: at(0),
  message: { role: 'user', content: 'Go' },
});

const call = (id: string, name: string, input: Record<string, unknown>) =>
  JSON.stringify({
    type: 'assistant',
    uuid: `a-${id}`,
    timestamp: at(1),
    message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] },
  });

const result = (id: string, content: string, isError = false) =>
  JSON.stringify({
    type: 'user',
    uuid: `r-${id}`,
    timestamp: at(20),
    message: {
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: id, content, is_error: isError }],
    },
  });

/** A result the host sent only the start of. */
function truncated(entry: string): string {
  const cut = JSON.parse(entry) as { message: { content: { truncated?: boolean }[] } };
  for (const block of cut.message.content) block.truncated = true;
  return JSON.stringify(cut);
}

/** The chat with these entries, its turn still open, so its work is not folded away. */
function show(...entries: string[]) {
  const chat = new Chat();
  render(<SessionChat chat={chat} agent="claude-code" readOnly />);
  act(() => chat.apply({ reset: true, history: 'end', entries: [prompt, ...entries] }));
  return (more: string[]) => act(() => chat.apply({ entries: more }));
}

const lineOf = (text: string) => screen.getByText(text).closest('[data-slot="trace-step"]');

describe('a call in a session’s chat', () => {
  it('counts the pages a search found and opens to their links', () => {
    show(
      call('s', 'WebSearch', { query: 'bun' }),
      result(
        's',
        `Links: ${JSON.stringify([
          { title: 'Bun', url: 'https://bun.sh' },
          { title: 'Bun docs', url: 'https://bun.sh/docs' },
        ])}`,
      ),
    );
    const words = 'common.chat.tools.done.searchFor{"query":"bun"}';
    expect(lineOf(words)?.textContent).toContain('common.chat.search.results{"count":2}');
    // The words name what it searched for, so nothing repeats it after them.
    expect(lineOf(words)?.textContent?.split('bun')).toHaveLength(2);
    fireEvent.click(screen.getByText(words));
    expect(screen.getByRole('link', { name: /Bun docs/ }).getAttribute('href')).toBe(
      'https://bun.sh/docs',
    );
  });

  it('counts at least the pages it can read of a search the host cut short', () => {
    const links = `Links: ${JSON.stringify([{ title: 'Bun', url: 'https://bun.sh' }])}`;
    show(call('s', 'WebSearch', { query: 'bun' }), truncated(result('s', links)));
    expect(lineOf('common.chat.tools.done.searchFor{"query":"bun"}')?.textContent).toContain(
      'common.chat.search.resultsAtLeast{"count":1}',
    );
  });

  it('says that the host cut an output short', () => {
    show(call('b', 'Bash', { command: 'ls' }), truncated(result('b', 'line 1')));
    fireEvent.click(screen.getByText('ls'));
    expect(lineOf('ls')?.textContent).toContain('sessions.chat.truncated');
  });

  it('keeps the thinking open while the agent thinks, and folds it once it acts', () => {
    const more = show(
      JSON.stringify({
        type: 'assistant',
        uuid: 't',
        timestamp: at(1),
        message: { role: 'assistant', content: [{ type: 'thinking', thinking: 'Look first.' }] },
      }),
    );
    expect(screen.getByText('Look first.')).toBeTruthy();
    more([call('b', 'Bash', { command: 'ls' })]);
    expect(screen.queryByText('Look first.')).toBeNull();
    fireEvent.click(screen.getByText(/^sessions\.chat\.thought/));
    expect(screen.getByText('Look first.')).toBeTruthy();
  });

  // What breaks this: what the agent told the person folded away as a thought.
  it('shows a note as words that say they are a summary, with the calls named between', () => {
    const tab = 'mcp__claude-in-chrome__tabs_context_mcp';
    show(
      call('b', 'Bash', { command: 'sleep 1' }),
      result('b', 'ok'),
      call('c', tab, {}),
      result('c', 'ok'),
      JSON.stringify({
        type: 'assistant',
        uuid: 'n',
        timestamp: at(21),
        message: {
          role: 'assistant',
          content: [{ type: 'thinking', thinking: 'The **fix** is live.', note: true }],
        },
      }),
      call('d', tab, {}),
      result('d', 'ok'),
    );
    const words = screen.getByText('fix').closest('p');
    expect(words?.textContent).toBe('The fix is live.\u00a0·\u00a0sessions.chat.note');
    expect(screen.queryByText(/^sessions\.chat\.thought/)).toBeNull();
    expect(
      screen.getByText(
        'common.chat.tools.group.command{"count":1}, sessions.chat.summary.called{"name":"Claude in Chrome","count":1}',
      ),
    ).toBeTruthy();
    expect(lineOf('Claude in Chrome')?.textContent).toContain('Tabs context');
  });

  // Breaks if a note is squeezed onto one line, as a list's preview is.
  it('keeps a note’s paragraphs, and its links open', () => {
    show(
      JSON.stringify({
        type: 'assistant',
        uuid: 'n',
        timestamp: at(21),
        message: {
          role: 'assistant',
          content: [
            {
              type: 'thinking',
              thinking: 'Opened [PR 12](https://a.dev/12).\n\nTests next.',
              note: true,
            },
          ],
        },
      }),
    );
    expect(screen.getByRole('link', { name: 'PR 12' }).getAttribute('href')).toBe(
      'https://a.dev/12',
    );
    expect(screen.getByText('Tests next.').textContent).toBe(
      'Tests next.\u00a0·\u00a0sessions.chat.note',
    );
  });

  // Breaks if every call of a connected app says the app and not what it acted on.
  it('names what a connected app’s call acted on before the app', () => {
    show(call('l', 'mcp__linear__get_issue', { id: 'WEB-214' }), result('l', 'ok'));
    expect(lineOf('WEB-214')?.textContent).not.toContain('Linear');
  });

  // Breaks if a retried edit reads as one file, and that one failed.
  it('says it was a call that failed beside a count of files', () => {
    const edit = { file_path: 'a.ts', old_string: 'a', new_string: 'b' };
    show(
      call('a', 'Edit', edit),
      result('a', 'String to replace not found.', true),
      call('b', 'Edit', edit),
      result('b', 'ok'),
    );
    expect(screen.getByText('sessions.chat.summary.edit{"count":1}')).toBeTruthy();
    expect(screen.getByText('sessions.chat.summary.failed{"count":1}')).toBeTruthy();
  });

  // Breaks if a mix wears its first call's glyph, or one sort of work loses its own.
  it('gives a group its work’s glyph, and a mix a plain one', () => {
    const glyph = (words: RegExp) =>
      screen.getByText(words).closest('[data-slot="trace-group"]')?.querySelector('svg')?.outerHTML;
    show(
      call('a', 'Bash', { command: 'pnpm test' }),
      result('a', 'ok'),
      call('b', 'Bash', { command: 'pnpm build' }),
      result('b', 'ok'),
    );
    const commands = glyph(/^common\.chat\.tools\.group\.command/);
    expect(commands).toContain('terminal');
    cleanup();
    show(
      call('a', 'Bash', { command: 'pnpm test' }),
      result('a', 'ok'),
      call('b', 'Edit', { file_path: 'a.ts', old_string: 'a', new_string: 'b' }),
      result('b', 'ok'),
    );
    expect(glyph(/^common\.chat\.tools\.group\.command/)).toContain('wrench');
  });

  it('names a page by its address, whole in its tooltip', () => {
    show(call('p', 'WebFetch', { url: 'https://www.bun.sh/docs' }), result('p', 'Docs'));
    expect(screen.getByText('bun.sh/docs').getAttribute('title')).toBe('https://www.bun.sh/docs');
  });

  it('shows why an edit failed and no count of lines it never changed', () => {
    show(
      call('e', 'Edit', { file_path: '/w/a.ts', old_string: 'a', new_string: 'b' }),
      result('e', 'String to replace not found.\nTry again.', true),
    );
    const line = lineOf('a.ts');
    expect(line?.hasAttribute('data-failed')).toBe(true);
    expect(screen.getByText('String to replace not found.')).toBeTruthy();
    expect(line?.textContent).not.toContain('+1');
  });
});

describe('subagents that have ended', () => {
  const agent = (id: string, description: string) =>
    call(id, 'Agent', { description, subagent_type: 'Explore' });

  it('fold into one line, each opening to all it answered', () => {
    const more = show(agent('a', 'Read the collector'), agent('b', 'Fix the table'));
    expect(screen.getByText('common.chat.tools.live.agents{"count":2}')).toBeTruthy();
    expect(screen.getByText('Read the collector')).toBeTruthy();

    more([result('a', 'It batches.\n\nEvery 5 seconds.'), result('b', 'No table there.', true)]);
    const ended = screen.getByText('common.chat.tools.group.agents{"count":2}');
    expect(screen.queryByText('Read the collector')).toBeNull();
    fireEvent.click(ended);

    fireEvent.click(screen.getByText('Read the collector'));
    expect(lineOf('Read the collector')?.textContent).toContain('Every 5 seconds.');
    // Its kind and how long it took, which has stopped counting.
    expect(screen.getAllByTitle('Explore')).toHaveLength(2);
    expect(lineOf('Read the collector')?.textContent).toContain('19s');
    const failed = lineOf('Fix the table');
    expect(failed?.textContent).toContain('sessions.chat.subagents.state.failed');
    expect(screen.getByText('No table there.').getAttribute('title')).toBe('No table there.');
    expect(failed?.querySelector('button')).not.toBeNull();
  });
});
