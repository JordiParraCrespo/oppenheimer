import type { InboxItem } from '@oppenheimer/frontend-consumer';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inboxCopy } from '../lib/inbox-copy';
import { InboxApprovalCard } from '../screens/inbox/inbox-reader/inbox-item-message/inbox-approval-card/inbox-approval-card';
import { approvalItem } from './inbox-items.spec-support';

/**
 * A bot's approval answered on its Inbox card. What breaks this: a row that
 * sends the other decision (Deny under Approve's number), or one on another
 * bot's card; a second answer taken while the first is on its way; Open chat
 * read as an answer; or a call approved without its request in sight.
 */

const decide = vi.hoisted(() => ({
  mutate: vi.fn(),
  isPending: false,
  variables: undefined as { decision: string } | undefined,
  error: null,
  reset: vi.fn(),
}));

vi.mock('@oppenheimer/frontend-consumer/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@oppenheimer/frontend-consumer/react')>()),
  useDecideBotApproval: () => decide,
}));
vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({
    to,
    params,
    ...props
  }: ComponentProps<'a'> & { to: string; params: { botId: string } }) => (
    <a {...props} href={to.replace('$botId', params.botId)} />
  ),
}));

afterEach(() => {
  cleanup();
  decide.mutate.mockReset();
  decide.isPending = false;
  decide.variables = undefined;
});

const base = approvalItem();
const item: Extract<InboxItem, { kind: 'approval' }> = {
  ...base,
  approval: Object.assign(Object.create(base.approval), {
    ...base.approval,
    input: { repository: 'acme/web' },
  }),
};

function renderCard(from = 'inbox.from.approval') {
  const copy = inboxCopy(item, ((key: string) => key) as never);
  render(<InboxApprovalCard item={item} copy={copy} from={from} age="now" />);
}

const row = (name: string) => screen.getByRole('button', { name });

describe('InboxApprovalCard', () => {
  it('asks what the bot wants, with the request, and sends the decision of the row pressed', () => {
    renderCard();
    expect(screen.getByRole('heading').textContent).toBe('Start a session');
    expect(screen.getByText('repository: acme/web')).toBeTruthy();

    fireEvent.click(row('inbox.approval.approve'));
    fireEvent.click(row('inbox.approval.deny'));
    expect(decide.mutate.mock.calls.map(([sent]) => sent)).toEqual([
      { id: 'b-1', approvalId: 'a-1', decision: 'approve' },
      { id: 'b-1', approvalId: 'a-1', decision: 'deny' },
    ]);
  });

  it('opens the bot’s chat from its last row, deciding nothing', () => {
    renderCard();
    const chat = screen.getByRole('link', { name: 'inbox.approval.openChat' });
    expect(chat.getAttribute('href')).toBe('/bots/b-1');
    fireEvent.click(chat);
    expect(decide.mutate).not.toHaveBeenCalled();
  });

  it('marks the decision on its way and holds the other, the chat still open to go to', () => {
    decide.isPending = true;
    decide.variables = { decision: 'deny' };
    renderCard();
    expect(row('inbox.approval.denying').getAttribute('aria-pressed')).toBe('true');
    expect(row('inbox.approval.approve').hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('link').hasAttribute('disabled')).toBe(false);
  });

  it('names the projects it comes from, and not that it is an approval, which the line says', () => {
    renderCard();
    expect(screen.queryByText(/inbox\.from\.approval/)).toBeNull();
    cleanup();
    renderCard('Wallet · inbox.from.approval');
    expect(screen.getByText(/Wallet/)).toBeTruthy();
  });
});
