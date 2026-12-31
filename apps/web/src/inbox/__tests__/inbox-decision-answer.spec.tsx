import type {
  SessionPermissionDecision,
  SessionQuestionDecision,
} from '@oppenheimer/shared/schemas/session-decision';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InboxPermissionAnswer } from '../screens/inbox/inbox-reader/inbox-item-message/inbox-session-card/inbox-permission-answer';
import { InboxQuestionAnswer } from '../screens/inbox/inbox-reader/inbox-item-message/inbox-session-card/inbox-question-answer';
import {
  type InboxAnswer,
  toAnswers,
} from '../screens/inbox/inbox-reader/inbox-item-message/inbox-session-card/lib/inbox-answer';

/**
 * A session's decision answered on its Inbox card. What breaks this: a
 * questionnaire that sends before its review, or skips a question; a single
 * choice sent with both a pick and words (the API refuses it,
 * `SESSIONS_033`); a review row that does not lead back to its question; a
 * permission answered by anything but the index of the option pressed, in
 * the dialog's own order.
 */

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    to,
    params,
    ...props
  }: ComponentProps<'a'> & { to: string; params: { sessionId: string } }) => (
    <a {...props} href={to.replace('$sessionId', params.sessionId)}>
      {children}
    </a>
  ),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, values?: { n?: number }) => (values?.n ? `${key}#${values.n}` : key),
  }),
}));

afterEach(cleanup);

const QUESTION: SessionQuestionDecision = {
  kind: 'question',
  id: 'toolu_1',
  questions: [
    {
      header: 'Scope',
      question: 'Which screens?',
      multiSelect: false,
      options: [
        { label: 'Wallet', description: null },
        { label: 'All', description: 'Every tab' },
      ],
    },
    {
      header: null,
      question: 'Which platforms?',
      multiSelect: true,
      options: [
        { label: 'iOS', description: null },
        { label: 'Android', description: null },
        { label: 'Web', description: null },
      ],
    },
  ],
};

function renderQuestion() {
  const onSend = vi.fn<(answers: InboxAnswer[]) => void>();
  render(
    <InboxQuestionAnswer
      decision={QUESTION}
      pending={false}
      onSend={onSend}
      alert={null}
      open={null}
    />,
  );
  return { onSend };
}

const option = (label: string) => screen.getByRole('button', { name: label });
const send = () => screen.queryByRole('button', { name: 'inbox.session.send' });
const next = () => screen.getByRole('button', { name: 'inbox.question.next' });

describe('InboxQuestionAnswer', () => {
  it('asks one question at a time and sends from the review, picks and words as given', () => {
    const { onSend } = renderQuestion();
    expect(screen.getByText('Which screens?')).toBeTruthy();
    expect(screen.queryByText('Which platforms?')).toBeNull();
    expect(send()).toBeNull();

    // One pick of a single choice is its answer: straight on to the next question.
    fireEvent.click(screen.getByRole('button', { name: /^All/ }));
    expect(screen.getByText('Which platforms?')).toBeTruthy();

    fireEvent.click(option('iOS'));
    fireEvent.click(option('Web'));
    fireEvent.change(screen.getByLabelText('inbox.session.otherLabel#2'), {
      target: { value: '  Linux ' },
    });
    expect(send()).toBeNull();
    fireEvent.click(next());

    fireEvent.click(send() as HTMLElement);
    const [answers] = onSend.mock.calls[0] ?? [];
    expect(toAnswers(answers ?? [])).toEqual([
      { picks: [1], other: null },
      { picks: [0, 2], other: 'Linux' },
    ]);
  });

  it('lets words replace the pick of a single choice, and a review row lead back to it', () => {
    const { onSend } = renderQuestion();
    fireEvent.click(option('Wallet'));
    fireEvent.click(screen.getByRole('button', { name: 'inbox.question.back' }));
    const own = screen.getByLabelText('inbox.session.otherLabel#1');
    fireEvent.change(own, { target: { value: 'Only settings' } });
    expect(option('Wallet').getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(next());

    fireEvent.change(screen.getByLabelText('inbox.session.otherLabel#2'), {
      target: { value: 'Linux' },
    });
    fireEvent.click(next());
    fireEvent.click(send() as HTMLElement);
    expect(toAnswers(onSend.mock.calls[0]?.[0] ?? [])[0]).toEqual({
      picks: [],
      other: 'Only settings',
    });

    // Back on a review row: the answer is kept, and Next question goes on
    // without changing it.
    fireEvent.click(
      screen.getAllByRole('button', { name: 'inbox.question.edit' })[0] as HTMLElement,
    );
    expect(screen.getByText('Which screens?')).toBeTruthy();
    fireEvent.click(next());
    expect(screen.getByText('Which platforms?')).toBeTruthy();
    fireEvent.click(next());
    expect(send()).not.toBeNull();
  });
});

describe('InboxPermissionAnswer', () => {
  const PERMISSION: SessionPermissionDecision = {
    kind: 'permission',
    id: 'perm-a',
    title: 'Do you want to proceed?',
    detail: 'Bash command\n  pnpm generate:api-client',
    options: [
      { label: 'Yes' },
      { label: "Yes, and don't ask again for pnpm commands" },
      { label: 'No, and tell Claude what to do differently (esc)' },
    ],
  };

  it('shows the command and answers by the index of the option pressed, in screen order', () => {
    const onChoose = vi.fn();
    render(
      <InboxPermissionAnswer
        sessionId="s-1"
        decision={PERMISSION}
        pending={false}
        onChoose={onChoose}
      />,
    );
    expect(screen.getByText(/pnpm generate:api-client/)).toBeTruthy();
    const rows = screen.getAllByRole('button').map((button) => button.textContent);
    expect(rows).toEqual(PERMISSION.options.map((each, index) => `${index + 1}${each.label}`));

    fireEvent.click(option("Yes, and don't ask again for pnpm commands"));
    expect(onChoose).toHaveBeenCalledWith(1);
    expect(screen.getByRole('link').getAttribute('href')).toBe('/sessions/s-1');
  });

  // What breaks this: the pressed option reading as nothing happened, or a second one pressed over it.
  it('says the option pressed is on its way, and holds the others', () => {
    const card = (pending: boolean) => (
      <InboxPermissionAnswer
        sessionId="s-1"
        decision={PERMISSION}
        pending={pending}
        onChoose={vi.fn()}
      />
    );
    const { rerender } = render(card(false));
    fireEvent.click(option('Yes'));
    rerender(card(true));
    const rows = screen.getAllByRole('button');
    expect(rows.map((row) => row.textContent)).toEqual([
      '1inbox.session.sending',
      "2Yes, and don't ask again for pnpm commands",
      '3No, and tell Claude what to do differently (esc)',
    ]);
    expect(rows.every((row) => row.hasAttribute('disabled'))).toBe(true);
    // Refused: every option is offered again under its own name.
    rerender(card(false));
    expect(option('Yes').getAttribute('aria-pressed')).toBe('false');
  });
});
