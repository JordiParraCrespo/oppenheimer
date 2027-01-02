import type { BotToolStep } from '@oppenheimer/frontend-consumer';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BotTrace } from '../bot-transcript/bot-activity/bot-trace';

/**
 * A run of tool calls as the chat's trace. What breaks this: Open session
 * read from a call's words rather than the session the call recorded, so a
 * reworded answer loses the link, or the link drawn away from its step;
 * calls made together drawn as loose lines instead of one folded group;
 * read-only calls folded with ones that change something, or named twice
 * when the same thing was read twice; a long output drawn whole in the
 * compact view, or cut with no way to the rest.
 */

// The words whose number a case reads.
const COUNTED =
  /search\.results|group\.agents|failedCount|activity\.seconds|activity\.subagentTokens/;

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({
    t: (key: string, values?: { count?: number; tokens?: string }) =>
      COUNTED.test(key) ? `${key} ${values?.count ?? values?.tokens}` : key,
    i18n: { resolvedLanguage: 'en' },
  }),
}));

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

describe('BotTrace', () => {
  it('opens the session a call started from that call’s own line, in a new tab', () => {
    render(
      <BotTrace
        steps={[step('a', { sessionId: SESSION }), step('b', { name: 'send_to_session' })]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /common\.chat\.tools\.group\.tools/ }));
    const [started, other] = screen.getAllByRole('listitem');
    const link = within(started).getByRole('link', { name: /bots\.chat\.openSession/ });
    expect(link.getAttribute('href')).toBe(`/sessions/${SESSION}`);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(within(other).queryByRole('link')).toBeNull();
  });

  // What breaks this: a prompt to a session cut short to make room for a second
  // way into it, beside the line that already names it.
  it('leaves the whole line to a prompt to a session it was given', () => {
    render(
      <BotTrace
        steps={[
          step('a', {
            name: 'send_to_session',
            input: { text: 'Go on', session_id: SESSION },
            sessionId: SESSION,
          }),
        ]}
      />,
    );
    expect(screen.getByText('Go on')).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('folds calls made together into one line that opens to a row each', () => {
    render(<BotTrace steps={[step('a'), step('b', { isError: true }), step('c')]} />);
    const summary = screen.getByRole('button', { name: /common\.chat\.tools\.group\.tools/ });
    expect(summary.textContent).toContain('common.chat.tools.failedCount');
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    fireEvent.click(summary);
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  // What breaks this: a call Gmail's limit stopped drawn in red as "failed",
  // and counted as a failure in its group, when it is a wait that passes.
  it('draws a call a rate limit stopped as a wait, not a failure, and does not count it as failed', () => {
    const limited = step('b', {
      name: 'archive_mail',
      output: 'MAIL_008: Gmail is limiting our requests',
      rateLimit: { system: 'Gmail', resetAt: new Date('2026-11-02T10:02:00.000Z') },
    });
    render(<BotTrace steps={[step('a', { name: 'archive_mail' }), limited]} />);
    const summary = screen.getByRole('button', { name: /common\.chat\.tools\.group\.tools/ });
    expect(summary.textContent).not.toContain('common.chat.tools.failedCount');
    fireEvent.click(summary);
    const line = screen.getAllByRole('listitem')[1];
    expect(line.textContent).toContain('bots.chat.activity.stepLimited');
    expect(line.textContent).not.toContain('common.chat.tools.failed');
  });

  it('draws a delegate call’s subagents under its line, each opening to its answer, a failed one said so', () => {
    const run = (task: string, status: 'completed' | 'timed_out', result: string) => ({
      task,
      status,
      result,
      toolCalls: ['get_pull_request'],
      inputTokens: 900,
      outputTokens: 100,
      durationMs: 12_400,
    });
    render(
      <BotTrace
        steps={[
          step('a', {
            name: 'delegate',
            input: { tasks: [{ task: 'Check #12' }, { task: 'Check #13' }] },
            subagents: [
              run('Check #12', 'completed', 'Checks pass.'),
              run('Check #13', 'timed_out', 'Stopped after 90 seconds, its limit.'),
              run('Check #14', 'completed', ''),
            ],
            allowedBy: 'Always allowed for ana',
          }),
        ]}
      />,
    );
    const line = screen.getByRole('button', { name: /common\.chat\.tools\.group\.agents/ });
    expect(line.textContent).toContain('group.agents 3');
    expect(line.textContent).toContain('failedCount 1');
    // Why the call ran without asking stays on its line.
    expect(line.textContent).toContain('Always allowed for ana');
    fireEvent.click(line);
    expect(line.closest('[data-slot=trace-group]')).toBeTruthy();
    const children = screen.getAllByRole('listitem').slice(1);
    expect(children.map((child) => child.textContent?.includes('subagent.timed_out'))).toEqual([
      false,
      true,
      false,
    ]);
    expect(children[0]?.textContent).toContain('activity.seconds 12');
    expect(children[0]?.textContent).toContain('subagentTokens 1K');
    expect(within(children[1] as HTMLElement).getByText(/Stopped after 90 seconds/)).toBeTruthy();
    fireEvent.click(within(children[0] as HTMLElement).getByRole('button', { name: /Check #12/ }));
    expect(screen.getByText('Checks pass.')).toBeTruthy();
    expect(screen.getByText('Get pull request')).toBeTruthy();
  });

  it.each(['failed', 'cancelled', 'timed_out'] as const)(
    'counts a child that ended %s as failed, and says how on its line',
    (status) => {
      const run = {
        task: 'Check #12',
        status,
        result: '',
        toolCalls: [],
        inputTokens: 0,
        outputTokens: 0,
        durationMs: 2_000,
      };
      render(<BotTrace steps={[step('a', { name: 'delegate', subagents: [run] })]} />);
      const line = screen.getByRole('button', { name: /group\.agents/ });
      expect(line.textContent).toContain('failedCount 1');
      fireEvent.click(line);
      expect(screen.getByText(`bots.chat.activity.subagent.${status}`)).toBeTruthy();
    },
  );

  it('says why a child stopped by its code, and keeps what it had written to open', () => {
    const run = {
      task: 'Check #12',
      status: 'timed_out' as const,
      result: 'Stopped after 90 seconds, its limit.\n\nWhat it had written:\nHalf way',
      written: 'Half way',
      cause: { code: 'timeLimit' as const, values: {} },
      toolCalls: [],
      inputTokens: 0,
      outputTokens: 0,
      durationMs: 90_000,
    };
    render(<BotTrace steps={[step('a', { name: 'delegate', subagents: [run] })]} />);
    fireEvent.click(screen.getByRole('button', { name: /group\.agents/ }));
    expect(screen.getByText('bots.chat.cause.timeLimit')).toBeTruthy();
    expect(screen.queryByText('Half way')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Check #12/ }));
    expect(screen.getByText('Half way')).toBeTruthy();
    expect(screen.queryByText(/its limit/)).toBeNull();
  });

  it('says why a child failed in the first line of its words when it has no code, never what it wrote', () => {
    const run = {
      task: 'Check #12',
      status: 'failed' as const,
      result: 'model overloaded\n\nWhat it had written:\nHalf way',
      toolCalls: [],
      inputTokens: 0,
      outputTokens: 0,
      durationMs: 2_000,
    };
    render(<BotTrace steps={[step('a', { name: 'delegate', subagents: [run] })]} />);
    fireEvent.click(screen.getByRole('button', { name: /group\.agents/ }));
    expect(screen.getByText('model overloaded')).toBeTruthy();
    expect(screen.queryByText(/Half way/)).toBeNull();
  });

  // What breaks this: "0 failed" after a delegation that went well, "0 tokens"
  // for a child whose spend nobody reported, a chevron that opens nothing.
  it('says nothing failed, spent or to open for a child that has none of it', () => {
    const run = {
      task: 'Check #12',
      status: 'completed' as const,
      result: '',
      toolCalls: [],
      inputTokens: 0,
      outputTokens: 0,
      durationMs: 2_000,
    };
    render(<BotTrace steps={[step('a', { name: 'delegate', subagents: [run] })]} />);
    const line = screen.getByRole('button', { name: /group\.agents/ });
    expect(line.textContent).not.toContain('failedCount');
    fireEvent.click(line);
    expect(screen.getByText('Check #12')).toBeTruthy();
    expect(screen.queryByText(/subagentTokens/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Check #12/ })).toBeNull();
  });

  it.each([
    [{ toolCalls: ['get_pull_request'], result: '' }, 'Get pull request'],
    [{ toolCalls: [], result: 'Checks pass.' }, 'Checks pass.'],
  ])('opens a child to the one of its tools and its answer that it has: %j', (kept, said) => {
    const run = {
      task: 'Check #12',
      status: 'completed' as const,
      inputTokens: 0,
      outputTokens: 0,
      durationMs: 2_000,
      ...kept,
    };
    render(<BotTrace steps={[step('a', { name: 'delegate', subagents: [run] })]} />);
    fireEvent.click(screen.getByRole('button', { name: /group\.agents/ }));
    const child = screen.getByRole('button', { name: /Check #12/ });
    expect(child.textContent).not.toContain('·');
    fireEvent.click(child);
    const opened = child.parentElement?.lastElementChild;
    expect(opened?.textContent).toBe(said);
    expect(opened?.querySelectorAll('[data-slot^=trace-]')).toHaveLength(1);
  });

  it('folds read-only calls into one Explored line naming each thing once, which another call ends', () => {
    render(
      <BotTrace
        steps={[
          step('a', { name: 'get_session', input: { sessionId: 's1' } }),
          step('b', { name: 'list_hosts' }),
          step('c', { name: 'get_session', input: { sessionId: 's2' } }),
          step('d', { name: 'search_mail', input: { query: 'invoice' } }),
          step('e', { name: 'sessions_start' }),
        ]}
      />,
    );
    const explored = screen.getByRole('button', { name: /common\.chat\.tools\.explored/ });
    expect(explored.textContent).toContain('common.chat.explored.read session');
    expect(explored.textContent?.match(/session/g)).toHaveLength(1);
    expect(explored.textContent).toContain('common.chat.explored.list hosts');
    expect(explored.textContent).toContain('common.chat.explored.search mail “invoice”');
    // The call that acts is its own line after the group.
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    fireEvent.click(explored);
    expect(screen.getAllByRole('listitem')).toHaveLength(5);
  });

  it('says Exploring while the call in flight is one more read', () => {
    const steps = [
      step('a', { name: 'get_session' }),
      step('b', { name: 'list_hosts', output: null }),
    ];
    const { rerender } = render(<BotTrace steps={steps} live />);
    expect(screen.getByRole('button', { name: /common\.chat\.tools\.exploring/ })).toBeTruthy();
    rerender(<BotTrace steps={steps} />);
    expect(screen.queryByRole('button', { name: /exploring/ })).toBeNull();
  });

  it('shows the first lines of a long output, cuts a long line to its head and tail, and opens the rest', () => {
    const long = `${'a'.repeat(300)}END`;
    const output = [long, ...Array.from({ length: 11 }, (_, i) => `line ${i + 2}`)].join('\n');
    render(<BotTrace steps={[step('a', { name: 'send_to_session', output })]} />);
    fireEvent.click(screen.getByRole('button', { name: /Send to session/ }));
    expect(screen.queryByText(/line 6/)).toBeNull();
    expect(screen.getByText(/ … a+END\s/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'common.chat.output.more' }));
    expect(screen.getByText(/line 12$/).textContent).toBe(output);
  });

  // What breaks this: the line of a command showing the folder or the host it
  // ran on, since its words are a list and only text fields were read.
  it('names the command a bot ran as it would be typed, and why it failed under it', () => {
    render(
      <BotTrace
        steps={[
          step('a', {
            name: 'mcp__oppenheimer__hosts_run',
            input: { host: 'build-02', cwd: '/srv/api', argv: ['pnpm', 'test', 'sign in'] },
            output: 'Ran on build-02. Exit code 1.\n2 of 40 failed',
            outcome: {
              kind: 'failed',
              reason: 'Exit code 1',
              cause: { code: 'exitCode', values: { exit: '1' } },
            },
          }),
        ]}
      />,
    );
    const [line] = screen.getAllByRole('listitem');
    expect(within(line).getByText("pnpm test 'sign in'")).toBeTruthy();
    expect(line.textContent).not.toContain('/srv/api');
    expect(within(line).getByText('common.chat.tools.failed')).toBeTruthy();
    // The code's words, in the reader's language, not the ones stored in English.
    expect(within(line).getByText('bots.chat.cause.exitCode')).toBeTruthy();
    expect(line.textContent).toContain('common.chat.tools.done.command');
    expect(line.textContent).not.toContain('2 of 40 failed');
  });

  // What breaks this: "Ran git push" over a command that is waiting on a card,
  // or that was counted among the ones that ran.
  it('says a call on a card was asked for, on a line of its own that no count takes in', () => {
    const command = (id: string, argv: string[], overrides: Partial<BotToolStep> = {}) =>
      step(id, { name: 'run_command', input: { argv }, ...overrides });
    render(
      <BotTrace
        steps={[
          command('a', ['git', 'add', '.']),
          command('b', ['git', 'commit'], { outcome: { kind: 'failed', reason: 'Exit code 1' } }),
          command('c', ['git', 'push'], { outcome: { kind: 'asked', reason: null } }),
        ]}
      />,
    );
    const group = screen.getByRole('button', { name: /common\.chat\.tools\.group\.command/ });
    expect(group.textContent).toContain('common.chat.tools.failedCount');
    const [asked, ...others] = screen.getAllByRole('listitem');
    expect(others).toHaveLength(0);
    expect(asked?.textContent).toContain('bots.chat.activity.asked.command git push');
    expect(asked?.textContent).not.toContain('common.chat.tools.done');
    expect(asked?.textContent).not.toContain('common.chat.tools.failed');
    fireEvent.click(group);
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('names a page by its address, whole in its tooltip, and why it did not open', () => {
    const url = 'https://www.bun.sh/docs/';
    render(
      <BotTrace
        steps={[
          step('a', {
            name: 'web_fetch',
            input: { url },
            output: 'Failed: The address answered 404.',
            outcome: { kind: 'failed', reason: 'The address answered 404.' },
          }),
        ]}
      />,
    );
    expect(screen.getByText('bun.sh/docs').getAttribute('title')).toBe(url);
    expect(screen.getByText('The address answered 404.').getAttribute('title')).toBe(
      'The address answered 404.',
    );
  });

  it('counts the pages a search found and opens to their links, the raw answer behind a button', () => {
    const output = `Web search results for query: "bun"\n\nLinks: ${JSON.stringify([
      { title: 'Bun', url: 'https://bun.sh' },
      { title: 'Bun docs', url: 'https://bun.sh/docs' },
    ])}`;
    render(
      <BotTrace steps={[step('a', { name: 'WebSearch', input: { query: 'bun' }, output })]} />,
    );
    const line = screen.getByRole('button', { name: /common\.chat\.tools\.done\.searchFor/ });
    expect(line.textContent).toContain('common.chat.search.results 2');
    fireEvent.click(line);
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      'https://bun.sh',
      'https://bun.sh/docs',
    ]);
    expect(screen.queryByText(/Links: /)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'common.chat.output.raw' }));
    expect(screen.getByText(/Links: /)).toBeTruthy();
  });

  it('counts at least the pages it can read of a search whose answer was cut', () => {
    const output = `Links: ${JSON.stringify([{ title: 'Bun', url: 'https://bun.sh' }])}\nIn sh…`;
    render(<BotTrace steps={[step('a', { name: 'WebSearch', output })]} />);
    expect(screen.queryByText('common.chat.search.results 1')).toBeNull();
    expect(screen.getByText('common.chat.search.resultsAtLeast 1')).toBeTruthy();
    fireEvent.click(screen.getByRole('button'));
    expect(screen.getByRole('link', { name: /Bun/ })).toBeTruthy();
  });

  it('draws a plan it wrote as one updated', () => {
    const input = { todos: [{ content: 'Read both', status: 'completed' }] };
    render(<BotTrace steps={[step('a', { name: 'TodoWrite', input })]} />);
    expect(screen.getByText('common.chat.tools.done.plan')).toBeTruthy();
  });

  it('opens a search that lists no pages, and a delegate call with no runs, to what they answered', () => {
    render(
      <BotTrace
        steps={[
          step('a', { name: 'WebSearch', input: { query: 'bun' }, output: 'Bun is a runtime.' }),
          step('b', { name: 'delegate', input: { tasks: [{ task: 'x' }] }, output: 'Refused.' }),
        ]}
      />,
    );
    const [search, delegate] = screen.getAllByRole('button');
    expect(search?.textContent).not.toContain('common.chat.search.results');
    fireEvent.click(search as HTMLElement);
    fireEvent.click(delegate as HTMLElement);
    expect(screen.getByText('Bun is a runtime.')).toBeTruthy();
    expect(screen.getByText('Refused.')).toBeTruthy();
  });

  // What breaks this: a rule's sentence pushing the count out, or taking its place.
  it('says why an asking call ran beside what it found, and not once it failed', () => {
    render(
      <BotTrace
        steps={[
          step('a', {
            name: 'WebSearch',
            output: `Links: ${JSON.stringify([{ title: 'Bun', url: 'https://bun.sh' }])}`,
            allowedBy: 'Always allowed for ana@acme.dev',
          }),
        ]}
      />,
    );
    expect(screen.getByText('Always allowed for ana@acme.dev').getAttribute('title')).toBe(
      'Always allowed for ana@acme.dev',
    );
    expect(screen.getByText('common.chat.search.results 1')).toBeTruthy();
    cleanup();
    render(
      <BotTrace
        steps={[
          step('a', { name: 'mail_archive', isError: true, allowedBy: 'Always allowed for ana' }),
        ]}
      />,
    );
    expect(screen.queryByText('Always allowed for ana')).toBeNull();
  });

  // What breaks this: a command that ran without its card and ended with an
  // exit code no longer saying who let it run.
  it('says why it ran without asking beside a call that ran and did not do its work', () => {
    const outcome = { kind: 'failed' as const, reason: 'Exit code 2' };
    render(<BotTrace steps={[step('a', { outcome, allowedBy: 'Always allowed for ana' })]} />);
    expect(screen.getByText('Exit code 2')).toBeTruthy();
    expect(screen.getByText('Always allowed for ana')).toBeTruthy();
  });

  it('offers no link for a call that recorded no session, whatever its words say', () => {
    render(<BotTrace steps={[step('a', { output: `Started session ${SESSION} on host h-1.` })]} />);
    expect(screen.queryByRole('link')).toBeNull();
  });
});
