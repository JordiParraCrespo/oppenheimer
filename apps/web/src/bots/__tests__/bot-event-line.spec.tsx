import {
  botMessage,
  checkBackEvent,
  dreamEvent,
  goalEvent,
  loopEvent,
  pullRequestEvent,
  routineEvent,
  sessionEvent,
  taskEvent,
} from '@oppenheimer/frontend-consumer/testing';
import type { BotMessageEvent, BotRoutineActivity } from '@oppenheimer/shared/schemas/bot';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BotEventLine } from '../bot-transcript/bot-event-line/bot-event-line';

/**
 * A decided approval's trace line, a routine's, a followed session's, and
 * another bot's message or answer naming the bot Oppenheimer
 * recorded. What breaks this:
 * the line read from the event's words (which are the bot's, in English, and
 * may change), so a denial draws as an approval, a routine as an approval, or
 * a translated line never appears; or a bot's message drawn as a line
 * that hides what it said.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({
    t: (key: string, values: Record<string, string | undefined> = {}) => {
      const { summary, name, objective, prompt, until, reason } = values;
      return [key, summary ?? name ?? objective ?? prompt ?? until, reason]
        .filter(Boolean)
        .join('|');
    },
    i18n: { resolvedLanguage: 'en' },
  }),
  Trans: ({ i18nKey, values }: { i18nKey: string; values?: { name?: string } }) =>
    `${i18nKey}|${values?.name ?? ''}`,
}));

afterEach(cleanup);

/** The colour of the line's glyph. */
const tone = () => document.querySelector('[data-slot="trace-event"]')?.getAttribute('data-tone');

const event = (
  outcome: 'approved' | 'denied' | 'failed',
  content = 'Ana approved: x',
  sessionId: string | null = null,
) =>
  botMessage({
    id: 'e1',
    role: 'event',
    content,
    event: { kind: 'approval', outcome, tool: 'sessions_start', summary: 'Start it', sessionId },
  });

describe('BotEventLine', () => {
  it('says what was decided from the event’s fields, whatever its words say', () => {
    render(<BotEventLine message={event('denied', 'Ana approved: something else')} />);
    expect(screen.getByText('bots.chat.event.denied|Start it').title).toBe(
      'bots.chat.event.denied|Start it',
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('draws a failed call apart from one that ran', () => {
    render(<BotEventLine message={event('failed')} />);
    expect(screen.getByText('bots.chat.event.failed|Start it')).toBeTruthy();
  });

  // What breaks this: "It failed" alone, and the reason only in the bot's own words, if it says it.
  it('says why an approved call failed', () => {
    render(
      <BotEventLine
        message={botMessage({
          id: 'e1',
          role: 'event',
          content: 'Ana approved a call, and it finished: Run pnpm test',
          event: {
            kind: 'approval',
            outcome: 'failed',
            tool: 'run_on_host',
            summary: 'Run pnpm test',
            sessionId: null,
            stage: 'finished',
            reason: 'Exit code 1',
            cause: { code: 'exitCode', values: { exit: '1' } },
          },
        })}
      />,
    );
    expect(screen.getByText('bots.chat.event.finishedFailed|Run pnpm test')).toBeTruthy();
    expect(screen.getByText('bots.chat.cause.exitCode')).toBeTruthy();
  });

  // What breaks this: a limit that lifts at an instant in UTC, or at no time at all.
  it('says until when a limit stopped an approved call, on the reader’s clock', () => {
    const until = '2026-12-31T14:05:00.000Z';
    render(
      <BotEventLine
        message={botMessage({
          id: 'e2',
          role: 'event',
          event: {
            kind: 'approval',
            outcome: 'failed',
            tool: 'mail_send',
            summary: 'Send it',
            sessionId: null,
            stage: 'finished',
            reason: 'Gmail is limiting requests',
            cause: { code: 'rateLimited', values: { system: 'Gmail', until } },
          },
        })}
      />,
    );
    const time = new Intl.DateTimeFormat('en', { timeStyle: 'short' }).format(new Date(until));
    expect(screen.getByText(`bots.chat.cause.rateLimited|${time}`)).toBeTruthy();
  });

  it('draws answered questions with each answer under the line, and a dismissal as dismissed', () => {
    const asked = (
      outcome: 'answered' | 'dismissed',
      answers: { question: string; answer: string }[] = [],
    ) =>
      botMessage({
        id: `e-${outcome}`,
        role: 'event',
        content: 'Ana answered your questions.',
        event: { kind: 'question', outcome, summary: 'Which repository?', answers },
      });
    render(
      <BotEventLine
        message={asked('answered', [{ question: 'Which repository?', answer: 'acme/api' }])}
      />,
    );
    expect(screen.getByText('bots.chat.question.answered|Which repository?')).toBeTruthy();
    expect(screen.getByText('acme/api')).toBeTruthy();
    cleanup();
    render(<BotEventLine message={asked('dismissed')} />);
    expect(screen.getByText('bots.chat.question.dismissed|Which repository?')).toBeTruthy();
  });

  // What breaks this: an answer drawn with the mark its row on the card had as
  // a chip, or the remark before a question lost with the card.
  it('says an answer as its row did, and unfolds what the bot said before it asked', () => {
    render(
      <BotEventLine
        message={botMessage({
          id: 'e-remark',
          role: 'event',
          content: 'Ana answered your questions.',
          event: {
            kind: 'question',
            outcome: 'answered',
            summary: 'Which one?',
            answers: [
              {
                question: 'Two branches are open. Which one should it target?',
                answer: 'main (Recommended); and tag it',
              },
            ],
          },
        })}
      />,
    );
    expect(screen.getByText('main; and tag it')).toBeTruthy();
    expect(screen.queryByText('Two branches are open.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Which one should it target?' }));
    expect(screen.getByText('Two branches are open.')).toBeTruthy();
  });

  it('checks only the fields of a form that were filled in', () => {
    render(
      <BotEventLine
        message={botMessage({
          id: 'e-form',
          role: 'event',
          content: 'Ana sent the form.',
          event: {
            kind: 'form',
            outcome: 'submitted',
            title: 'Release',
            values: [
              { label: 'Version', value: '1.2' },
              { label: 'Notes', value: '' },
            ],
          },
        })}
      />,
    );
    expect(screen.getByText('1.2').closest('dd')?.querySelector('svg')).toBeTruthy();
    const blank = screen.getByText('bots.chat.form.blank');
    expect(blank.closest('dd')?.querySelector('svg')).toBeNull();
  });

  const routine = (activity: BotRoutineActivity, reason: string | null) =>
    botMessage({
      id: 'e3',
      turnId: null,
      role: 'event',
      content: 'Your routine "Morning PR digest" was paused.',
      event: routineEvent({
        activity,
        automationId: 'a-1',
        runId: null,
        name: 'Morning PR digest',
        reason,
      }),
    });

  // What breaks this: a pause the owner made, or a routine's run, drawn as a
  // line in the middle of the chat; or a pause the owner must fix, or a run
  // that never happened, drawn as nothing.
  it('draws nothing for what the owner did or a run, and a line that says why for what needs them', () => {
    for (const activity of ['ran', 'saved', 'changed', 'resumed', 'deleted'] as const) {
      const { container } = render(<BotEventLine message={routine(activity, null)} />);
      expect(container.textContent).toBe('');
      cleanup();
    }
    const { container } = render(
      <BotEventLine message={routine('paused', 'user')} action={<a href="/x">open</a>} />,
    );
    expect(container.textContent).toBe('');
    cleanup();

    render(
      <BotEventLine
        message={routine('paused', 'bot_provider_missing')}
        action={<a href="/x">open</a>}
      />,
    );
    expect(tone()).toBe('warning');
    expect(screen.getByText('bots.chat.event.routinePaused|Morning PR digest')).toBeTruthy();
    expect(screen.getByText('bots.chat.routineReason.bot_provider_missing')).toBeTruthy();
    expect(screen.getByText('open')).toBeTruthy();
    cleanup();

    render(<BotEventLine message={routine('failed', 'something-new')} />);
    expect(tone()).toBe('danger');
    expect(screen.getByText('bots.chat.event.routineDidNotRun|Morning PR digest')).toBeTruthy();
    expect(screen.getByText('bots.chat.routineReason.unknown')).toBeTruthy();
  });

  it('links the session an approved call started, in a new tab', () => {
    render(<BotEventLine message={event('approved', 'Ana approved: x', 's-1')} />);
    const link = screen.getByRole('link', { name: /bots\.chat\.openSession/ });
    expect(link.getAttribute('href')).toBe('/sessions/s-1');
    expect(link.getAttribute('target')).toBe('_blank');
  });

  // What breaks this: a second way in beside the line over the bot's next words.
  it('offers no link for an approved prompt to a session, which the next words name', () => {
    const sent = botMessage({
      id: 'e9',
      role: 'event',
      event: {
        kind: 'approval',
        outcome: 'approved',
        tool: 'send_to_session',
        summary: 'Send it',
        sessionId: 's-1',
      },
    });
    render(<BotEventLine message={sent} />);
    expect(screen.getByText(/Send it/)).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('offers no link when the call started no session', () => {
    render(<BotEventLine message={event('approved')} />);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('draws another bot’s ask on a line naming the recorded sender, open to what it asked', () => {
    const asked = botMessage({
      id: 'e2',
      role: 'event',
      content: 'Which task is PR 412?\nThanks.',
      event: { kind: 'bot_message', fromBotId: 'b1', fromBotName: 'Ada', expectsReply: true },
    });
    const { container } = render(<BotEventLine message={asked} />);
    expect(screen.getByText('bots.chat.event.peerAsk|Ada')).toBeTruthy();
    expect(container.textContent).toContain('Which task is PR 412?\nThanks.');
    expect(container.querySelector('[data-message-id="e2"]')).toBeTruthy();
    expect(
      screen
        .getByRole('button', { name: /bots\.chat\.event\.peerAsk\|Ada/ })
        .getAttribute('aria-expanded'),
    ).toBe('true');
  });

  it('draws an answer by how it came back: replied, or could not answer', () => {
    const reply = (outcome: 'answered' | 'failed') =>
      botMessage({
        id: 'e3',
        role: 'event',
        content: 'Task 7.',
        event: { kind: 'bot_reply', fromBotId: 'b2', fromBotName: 'Grace', outcome },
      });
    render(<BotEventLine message={reply('answered')} />);
    expect(screen.getByText('bots.chat.event.peerAnswered|Grace')).toBeTruthy();
    cleanup();
    render(<BotEventLine message={reply('failed')} />);
    expect(screen.getByText('bots.chat.event.peerFailed|Grace')).toBeTruthy();
  });
  // What breaks this: a long answer from another bot spread open across the
  // transcript again, or a fold the person cannot open to read it.
  it('folds another bot’s answer to its lead until the person opens it', () => {
    const answered = botMessage({
      id: 'e5',
      role: 'event',
      content: 'Automatic replies use a text-only path.',
      event: { kind: 'bot_reply', fromBotId: 'b2', fromBotName: 'Oppie', outcome: 'answered' },
    });
    const { container } = render(<BotEventLine message={answered} />);
    const lead = screen.getByRole('button', { name: /bots\.chat\.event\.peerAnswered\|Oppie/ });
    expect(lead.getAttribute('aria-expanded')).toBe('false');
    expect(container.textContent).not.toContain('text-only path');
    fireEvent.click(lead);
    expect(lead.getAttribute('aria-expanded')).toBe('true');
    expect(container.textContent).toContain('Automatic replies use a text-only path.');
  });

  // What breaks this: a session that failed drawn like one that finished,
  // or a wake with no way to the session the person has to look at.
  it('draws a followed session that woke the bot by its state, with the session to open', () => {
    const woke = (state: 'completed' | 'failed') =>
      botMessage({
        id: 'e4',
        role: 'event',
        content: 'The session "Research" (s-2) you follow: its task #1 finished.',
        event: sessionEvent({
          subscriptionId: 'sub-1',
          sessionId: 's-2',
          sessionName: 'Research',
          turn: 1,
          state,
        }),
      });
    const { container } = render(<BotEventLine message={woke('completed')} />);
    expect(screen.getByText('bots.chat.event.session.completed|Research')).toBeTruthy();
    expect(screen.getByRole('link', { name: /bots\.chat\.openSession/ }).getAttribute('href')).toBe(
      '/sessions/s-2',
    );
    expect(container.querySelector('.text-danger')).toBeNull();
    cleanup();
    const failed = render(<BotEventLine message={woke('failed')} />);
    expect(screen.getByText('bots.chat.event.session.failed|Research')).toBeTruthy();
    expect(failed.container.querySelector('.text-danger')).toBeTruthy();
  });
  it('draws a goal’s continuation and how it ended from the event, a stop in red', () => {
    const goal = (activity: 'continued' | 'stopped') =>
      botMessage({
        id: `g-${activity}`,
        role: 'event',
        content: 'Continue toward your goal…',
        event: goalEvent({
          activity,
          goalId: 'goal-1',
          objective: 'Ship it',
          step: 2,
          limit: 5,
          reason: activity === 'stopped' ? 'failed' : null,
        }),
      });
    render(<BotEventLine message={goal('continued')} />);
    expect(screen.getByText(/^bots\.chat\.event\.goal\.continued/)).toBeTruthy();
    const stopped = render(<BotEventLine message={goal('stopped')} />);
    expect(screen.getByText(/^bots\.chat\.event\.goal\.stopped/)).toBeTruthy();
    expect(stopped.container.querySelector('.text-danger')).toBeTruthy();
  });

  // What breaks this: the reviewer's reason lost from the line, or a stop's
  // status code shown to the person as if it were a reason.
  it('draws a goal the reviewer found met with its reason, and no code beside a stop', () => {
    const goal = (activity: 'met' | 'stopped', reason: string) =>
      botMessage({
        id: `g-${activity}`,
        role: 'event',
        content: 'Goal ended',
        event: goalEvent({
          activity,
          goalId: 'goal-1',
          objective: 'Ship it',
          step: 2,
          limit: 20,
          reason,
        }),
      });
    render(<BotEventLine message={goal('met', 'CI is green on main')} />);
    expect(screen.getByText(/^bots\.chat\.event\.goal\.met/)).toBeTruthy();
    expect(screen.getByText(/CI is green on main/)).toBeTruthy();
    render(<BotEventLine message={goal('stopped', 'failed')} />);
    expect(screen.queryByText('failed')).toBeNull();
  });

  const JOB: Omit<Extract<BotMessageEvent, { kind: 'job' }>, 'state'> = {
    kind: 'job',
    jobId: 'j-1',
    name: 'build',
    command: 'pnpm build',
    exitCode: 1,
    durationMs: 7_000,
    published: [],
  };
  const APPROVAL = {
    kind: 'approval',
    tool: 'sessions_start',
    summary: 'Start it',
    sessionId: null,
  } as const;
  const ASK = {
    kind: 'github_ask',
    installationId: 'i-1',
    githubRepoId: '1',
    repository: 'acme/app',
    number: 128,
    isPullRequest: true,
    actorLogin: 'ana',
  } as const;

  // What breaks this: a failure in the quiet ink of what went well, or what went well in red.
  it.each<[string, BotMessageEvent, string]>([
    ['approved', { ...APPROVAL, outcome: 'approved' }, 'default'],
    ['denied', { ...APPROVAL, outcome: 'denied' }, 'danger'],
    ['failed', { ...APPROVAL, outcome: 'failed' }, 'danger'],
    ['checkBack', checkBackEvent(), 'default'],
    ['dream', dreamEvent(), 'default'],
    ['loop', loopEvent({ activity: 'ran' }), 'default'],
    ['loop', loopEvent({ activity: 'stopped' }), 'danger'],
    ['pullRequest', pullRequestEvent({ event: 'review' }), 'default'],
    ['pullRequest', pullRequestEvent({ event: 'check_failed' }), 'danger'],
    ['task', taskEvent({ event: 'completed' }), 'default'],
    ['task', taskEvent({ event: 'blocked' }), 'danger'],
    ['job', { ...JOB, state: 'succeeded', exitCode: 0 }, 'default'],
    ['job', { ...JOB, state: 'failed' }, 'danger'],
    [
      'peerFailed',
      { kind: 'bot_reply', fromBotId: 'b2', fromBotName: 'Ada', outcome: 'failed' },
      'danger',
    ],
    [
      'peerAnswered',
      { kind: 'bot_reply', fromBotId: 'b2', fromBotName: 'Ada', outcome: 'answered' },
      'default',
    ],
    [
      'peerMessage',
      { kind: 'bot_message', fromBotId: 'b2', fromBotName: 'Ada', expectsReply: false },
      'default',
    ],
    ['githubAsk', { ...ASK, via: 'label', url: null }, 'default'],
  ])('draws %s from its event, red only for a failure', (kind, woke, colour) => {
    const { container } = render(
      <BotEventLine message={botMessage({ id: 'w', role: 'event', content: 'x', event: woke })} />,
    );
    expect(container.textContent).toContain(`bots.chat.event.${kind}`);
    expect(tone()).toBe(colour);
  });

  // What breaks this: a loop's line that says it ran, and what it runs nowhere.
  // Or a long goal that stopped, its own words three lines long and in the tooltip too, and
  // that it stopped nowhere.
  it.each<[string, BotMessageEvent, string | RegExp]>([
    ['a loop that ran', loopEvent({ activity: 'ran', prompt: 'Check it' }), 'Check it'],
    ['a loop that ended', loopEvent({ activity: 'expired' }), /event\.loop\.expired/],
    ['a goal', goalEvent({ activity: 'continued', objective: 'Ship it' }), 'Ship it'],
    ['a stopped goal', goalEvent({ activity: 'stopped' }), /event\.goal\.stopped/],
    ['a job', { ...JOB, state: 'succeeded' }, 'pnpm build'],
  ])('says in the tooltip of %s what its line cannot', (_what, woke, says) => {
    render(<BotEventLine message={botMessage({ id: 'w', role: 'event', event: woke })} />);
    expect(screen.getByTitle(says)).toBeTruthy();
  });

  // What breaks this: a goal of 2,000 characters whose line is three lines of it, and what
  // happened to it only in a tooltip, which a phone does not have.
  it.each<[string, BotMessageEvent]>([
    ['goal', goalEvent({ activity: 'stopped', objective: 'word '.repeat(400) })],
    ['loop', loopEvent({ activity: 'ended', prompt: 'word '.repeat(400) })],
  ])('quotes only the start of a long %s, and the whole of it in the tooltip', (_what, woke) => {
    render(<BotEventLine message={botMessage({ id: 'w', role: 'event', event: woke })} />);
    const line = screen.getByTitle(/(word ){300}/);
    expect(line.textContent).toMatch(/word…/);
    expect(line.textContent?.length).toBeLessThan(300);
  });

  it('quotes 80 characters whole, and cuts the 81st', () => {
    const quoted = (objective: string) => {
      const event = goalEvent({ activity: 'stopped', objective });
      const { container } = render(
        <BotEventLine message={botMessage({ id: 'w', role: 'event', event })} />,
      );
      return container.textContent;
    };
    expect(quoted('a'.repeat(80))).toContain('a'.repeat(80));
    expect(quoted('b'.repeat(81))).not.toContain('b'.repeat(80));
  });

  it('links an ask on GitHub to where it was asked, and to nowhere when it is unknown', () => {
    const url = 'https://github.com/acme/app/pull/128#c1';
    render(
      <BotEventLine
        message={botMessage({ id: 'w', role: 'event', event: { ...ASK, via: 'mention', url } })}
      />,
    );
    expect(screen.getByRole('link').getAttribute('href')).toBe(url);
    cleanup();
    render(
      <BotEventLine
        message={botMessage({
          id: 'w',
          role: 'event',
          event: { ...ASK, via: 'mention', url: null },
        })}
      />,
    );
    expect(screen.queryByRole('link')).toBeNull();
  });
});
