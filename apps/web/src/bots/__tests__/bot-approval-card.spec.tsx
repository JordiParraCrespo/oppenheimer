import type { BotApprovalDetails, BotApprovalEntity } from '@oppenheimer/frontend-consumer';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { kernelResolving } from '../../__tests__/support/kernel';
import { BotApprovalCard } from '../bot-chat-body/bot-approval-card/bot-approval-card';

/**
 * The Needs input card, over a fake API. What breaks this: a card drawn when
 * nothing waits; a row the API did not offer, or the offered ones out of its
 * order; Approve sending anything but this card's id; Deny answering at once
 * instead of asking what to do instead, or losing the note; a key typed in a
 * field deciding the card; a refusal of the API that says nothing.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  // Who and what a line is about, read back after its key.
  useTranslation: () => ({
    t: (key: string, values?: { name?: string; subject?: string | null }) =>
      [key, values?.name ?? values?.subject].filter(Boolean).join(' '),
    i18n: { resolvedLanguage: 'en' },
  }),
}));

// The mic needs a signed-in kernel, and is not what is looked at here.
vi.mock('@oppenheimer/frontend-consumer/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@oppenheimer/frontend-consumer/react')>()),
  useVoiceDictation: () => ({ available: false, transcribe: async () => null }),
}));

const details = (extra: Partial<BotApprovalDetails> = {}): BotApprovalDetails => ({
  input: { task: 'Fix it' },
  subjectLabel: null,
  sharesOutside: false,
  reviewNote: null,
  reaches: ['once'],
  reach: null,
  decisions: ['approve', 'deny', 'stop'],
  ...extra,
});
const cardOf = (
  id: string,
  summary: string,
  extra: Partial<BotApprovalDetails> = {},
  mail: BotApprovalEntity['mail'] = null,
): BotApprovalEntity => ({
  id,
  turnId: 't-1',
  tool: 'sessions_start',
  summary,
  status: 'pending',
  result: null,
  createdAt: new Date(0),
  details: details(extra),
  mail,
  isPending: true,
});
const COMMENT: Partial<BotApprovalDetails> = {
  subjectLabel: 'acme/docs',
  reaches: ['once', 'subject', 'tool'],
  decisions: ['approve', 'approve_for_subject', 'approve_always', 'deny', 'stop'],
};

let waiting: BotApprovalEntity | null;
const decideApproval = vi.fn(async (..._args: unknown[]) => ({}));
const app = kernelResolving((token) =>
  token === 'BotsRepository'
    ? { findPendingApproval: async () => waiting, decideApproval }
    : { capture: () => undefined, findAll: async () => [] },
);

async function open(keysFrom?: ComponentProps<typeof BotApprovalCard>['keysFrom']) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const drawn = render(
    <QueryClientProvider client={client}>
      <OppenheimerProvider app={app}>
        <textarea aria-label="composer" />
        <BotApprovalCard botId="bot-1" name="Scout" keysFrom={keysFrom} />
      </OppenheimerProvider>
    </QueryClientProvider>,
  );
  if (waiting) await screen.findByText(waiting.summary);
  else await act(async () => {});
  return { ...drawn, readAgain: () => act(() => client.invalidateQueries()) };
}

const choices = () =>
  screen.getAllByRole('button').filter((button) => button.hasAttribute('aria-keyshortcuts'));
const row = (name: string) => {
  const found = choices().find((button) => button.textContent?.includes(`approval.${name}`));
  if (!found) throw new Error(`a row for ${name}`);
  return found;
};
const keys = () => choices().map((button) => button.getAttribute('aria-keyshortcuts'));
const marked = () =>
  screen.queryAllByRole('button', { pressed: true }).map((button) => button.textContent);
const note = () => screen.queryByRole<HTMLTextAreaElement>('textbox', { name: /noteLabel/ });
const press = (target: Element, key?: string) =>
  act(async () => {
    if (key) fireEvent.keyDown(target, { key });
    else fireEvent.click(target);
  });
const sent = (decision: string, words?: string, id = 'a-1') => ['bot-1', id, decision, words];

beforeEach(() => {
  waiting = cardOf('a-1', 'Start Claude Code on build-02');
});
afterEach(() => {
  cleanup();
  decideApproval.mockReset().mockResolvedValue({});
});

describe('BotApprovalCard', () => {
  it('draws nothing when the bot waits on nothing', async () => {
    waiting = null;
    await open();
    expect(screen.queryByRole('group')).toBeNull();
  });

  it('says who wants to do what with which tool, and Approve answers this card', async () => {
    await open();
    expect(screen.getByRole('group', { name: 'bots.chat.approval.needsInput' })).toBeTruthy();
    expect(screen.getByText('bots.chat.approval.title Scout')).toBeTruthy();
    expect(screen.getByText('sessions_start')).toBeTruthy();
    expect(screen.getByText('bots.chat.approval.detail Scout')).toBeTruthy();
    expect(marked()).toEqual([]);
    await press(row('approve'));
    expect(decideApproval.mock.calls).toEqual([sent('approve')]);
  });

  it('draws the decisions the API offers, in its order, each on its key', async () => {
    waiting = cardOf('a-1', 'Comment on acme/docs#4', COMMENT);
    await open();
    expect(keys()).toEqual(['Y', 'P', 'A', 'N', 'C']);
    expect(row('approveOnce')).toBeTruthy();
    // What follows a no is written on its row, with who hears it.
    expect(row('deny').textContent).toContain('bots.chat.approval.denyHint Scout');
    expect(row('stop').textContent).toContain('bots.chat.approval.stopHint Scout');
  });

  it('draws no note for a call that says it all itself', async () => {
    waiting = cardOf('a-1', 'Start Claude Code');
    await open();
    expect(document.querySelector('[data-slot="alert"]')).toBeNull();
  });

  it('says why it asks by its code, in the reader’s language, over the words stored with it', async () => {
    waiting = cardOf('a-1', 'Allow git on mac-mini', {
      reviewNote: 'mac-mini refused: this program is not on the host’s allowlist',
      reviewCause: { code: 'hostRefused', values: { host: 'mac-mini' } },
    });
    await open();
    expect(screen.getByText('bots.chat.cause.hostRefused')).toBeTruthy();
    expect(screen.queryByText(/refused:/)).toBeNull();
  });

  it('offers to always allow the tool on what the call acts on, and says why a rule paused it', async () => {
    waiting = cardOf('a-1', 'Comment on acme/docs#4', {
      ...COMMENT,
      sharesOutside: true,
      reviewNote: 'Paused by your rule “Ask before payments”',
    });
    await open();
    expect(screen.getByText('Paused by your rule “Ask before payments”')).toBeTruthy();
    expect(screen.getByText('bots.chat.approval.sharesOutside')).toBeTruthy();
    expect(row('alwaysFor').textContent).toContain('acme/docs');
    await press(row('alwaysFor'));
    expect(decideApproval.mock.calls).toEqual([sent('approve_for_subject')]);
  });

  it('offers only this call for a merge', async () => {
    waiting = cardOf('a-1', 'Merge acme/docs#4', { subjectLabel: 'acme/docs' });
    await open();
    expect(keys()).toEqual(['Y', 'N', 'C']);
  });

  it('shows the whole message a yes sends', async () => {
    waiting = cardOf(
      'a-1',
      'Send a mail to ana@acme.dev',
      {},
      {
        kind: 'new',
        connectionId: 'c-1',
        accountEmail: 'me@acme.dev',
        from: { email: 'me@acme.dev', name: null },
        to: ['ana@acme.dev'],
        cc: [],
        bcc: [],
        recipientsFromMail: false,
        subject: 'Friday',
        body: 'The release goes out on Friday.',
        signature: true,
        original: null,
        threadId: null,
        attachments: [],
        draftId: null,
        draftMessageId: null,
      },
    );
    await open();
    expect(screen.getByText('The release goes out on Friday.')).toBeTruthy();
    expect(screen.getByText('common.chat.mail.signature')).toBeTruthy();
  });

  it('asks what to do instead before denying, and sends the note with the no', async () => {
    await open();
    await press(row('deny'));
    // The words typed next are the note's, and no other row can be pressed meanwhile.
    expect(document.activeElement).toBe(note());
    expect(marked()).toEqual([expect.stringContaining('denyHint')]);
    await press(row('approve'));
    await press(document.body, 'y');
    expect(decideApproval).not.toHaveBeenCalled();
    fireEvent.change(note() as Element, { target: { value: 'Use staging' } });
    decideApproval.mockReturnValueOnce(new Promise(() => {}));
    await press(screen.getByRole('button', { name: 'bots.chat.approval.deny' }));
    await waitFor(() => expect(decideApproval.mock.calls).toEqual([sent('deny', 'Use staging')]));
    await waitFor(() => expect(note()?.readOnly).toBe(true));
  });

  // What breaks this: the focus left on nothing, or put on Approve, where the
  // next Enter would run the call that was being refused.
  it('goes back to Deny when the note is cancelled', async () => {
    await open();
    await press(document.body, 'n');
    expect(decideApproval).not.toHaveBeenCalled();
    await press(screen.getByRole('button', { name: 'bots.chat.approval.cancel' }));
    expect(note()).toBeNull();
    expect(marked()).toEqual([]);
    expect(document.activeElement).toBe(row('deny'));
  });

  it('keeps a refused note, and goes back to it', async () => {
    await open();
    await press(row('deny'));
    fireEvent.change(note() as Element, { target: { value: 'Use staging' } });
    decideApproval.mockRejectedValueOnce(new Error('offline'));
    const submit = screen.getByRole('button', { name: 'bots.chat.approval.deny' });
    submit.focus();
    await press(submit);
    await screen.findByRole('alert');
    expect(note()?.value).toBe('Use staging');
    expect(document.activeElement).toBe(note());
  });

  // What breaks this: a note begun for one call sent as the refusal of the
  // next, or the rest of its words read as the next one's keys.
  it('starts afresh on the next call', async () => {
    const { readAgain } = await open();
    await press(row('deny'));
    waiting = cardOf('a-2', 'Merge acme/docs#4');
    await readAgain();
    await screen.findByText('Merge acme/docs#4');
    expect(note()).toBeNull();
    await press(document.body, 'y');
    expect(decideApproval).not.toHaveBeenCalled();
    await press(row('stop'));
    expect(decideApproval.mock.calls).toEqual([sent('stop', undefined, 'a-2')]);
  });

  const next = async (readAgain: () => Promise<void>) => {
    // The stream closes a card before it reads the next one.
    waiting = null;
    await readAgain();
    await waitFor(() => expect(screen.queryByRole('group')).toBeNull());
    waiting = cardOf('a-2', 'Merge acme/docs#4');
    await readAgain();
    await screen.findByText('Merge acme/docs#4');
  };

  it('takes no key from the page after a refused note was cut short', async () => {
    const { readAgain } = await open();
    await press(row('deny'));
    decideApproval.mockRejectedValueOnce(new Error('offline'));
    await press(screen.getByRole('button', { name: 'bots.chat.approval.deny' }));
    await screen.findByRole('alert');
    await next(readAgain);
    await press(document.body, 'y');
    expect(decideApproval).toHaveBeenCalledTimes(1);
  });

  // What breaks this: keys that stay off for every card after a note that was left unsent.
  it('takes them again a moment after the cut', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    onTestFinished(() => void vi.useRealTimers());
    const { readAgain } = await open();
    await press(row('deny'));
    await next(readAgain);
    await press(document.body, 'y');
    expect(decideApproval).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    await press(document.body, 'y');
    expect(decideApproval.mock.calls).toEqual([sent('approve', undefined, 'a-2')]);
  });

  it('takes the next call’s keys at once when the note was sent', async () => {
    const { readAgain } = await open();
    await press(row('deny'));
    await press(screen.getByRole('button', { name: 'bots.chat.approval.deny' }));
    await next(readAgain);
    await press(document.body, 'y');
    expect(decideApproval.mock.calls.at(-1)).toEqual(sent('approve', undefined, 'a-2'));
  });

  it.each([
    ['approve', 'approving'],
    ['stop', 'stopping'],
  ])('marks %s while it is on its way, says so, and holds the others', async (name, going) => {
    await open();
    decideApproval.mockReturnValueOnce(new Promise(() => {}));
    await press(row(name));
    expect(await screen.findByText(`bots.chat.approval.${going}`)).toBeTruthy();
    expect(marked()).toEqual([expect.stringContaining(`bots.chat.approval.${name}`)]);
    await press(row('approve'));
    await press(row('stop'));
    await press(document.body, 'y');
    expect(decideApproval).toHaveBeenCalledTimes(1);
  });

  it('says so when the API refuses, and takes the decision again', async () => {
    await open('card');
    decideApproval.mockRejectedValueOnce(new Error('offline'));
    row('stop').focus();
    await press(row('stop'));
    await screen.findByRole('alert');
    expect(marked()).toEqual([]);
    // Its keys are heard only in the card here, so the focus is still on the row.
    expect(document.activeElement).toBe(row('stop'));
    await press(document.activeElement as Element, 'c');
    expect(decideApproval.mock.calls).toEqual([sent('stop'), sent('stop')]);
  });

  it('decides on a bare key press, never on a key typed in a field, with a modifier, or a number', async () => {
    await open();
    await press(screen.getByRole('textbox', { name: 'composer' }), 'y');
    fireEvent.keyDown(document.body, { key: 'y', metaKey: true });
    await press(row('approve'), '1');
    expect(decideApproval).not.toHaveBeenCalled();
    await press(document.body, 'c');
    expect(decideApproval.mock.calls).toEqual([sent('stop')]);
  });

  // What breaks this: a letter typed on the session beside the chat deciding
  // the card, which a narrow window hides under that session.
  it('beside a session, takes its keys only from the card', async () => {
    await open('card');
    await press(document.body, 'y');
    expect(decideApproval).not.toHaveBeenCalled();
    await press(row('approve'), 'y');
    expect(decideApproval).toHaveBeenCalledTimes(1);
  });
});
