import type { InboxItem } from '@oppenheimer/frontend-consumer';
import { AppError } from '@oppenheimer/frontend-core';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kernelResolving } from '../../__tests__/support/kernel';
import { inboxCopy } from '../lib/inbox-copy';
import { InboxApprovalCard } from '../screens/inbox/inbox-reader/inbox-item-message/inbox-approval-card/inbox-approval-card';
import { approvalItem } from './inbox-items.spec-support';

/**
 * A bot's approval answered on its Inbox card. What breaks this: a row that
 * sends the other decision (Deny under Approve's number), or one on another
 * bot's card; a second answer taken while the first is on its way; Open chat
 * read as an answer; or a call approved without its request in sight.
 */

const decideApproval = vi.fn<(...sent: unknown[]) => Promise<unknown>>();
const app = kernelResolving((token) =>
  token === 'BotsRepository' ? { decideApproval } : { capture: () => undefined },
);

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

beforeEach(() => {
  decideApproval.mockReset().mockResolvedValue({});
});
afterEach(cleanup);

const base = approvalItem();
const itemOf = (input: object): Extract<InboxItem, { kind: 'approval' }> => ({
  ...base,
  approval: Object.assign(Object.create(base.approval), { ...base.approval, input }),
});

function renderCard(from = 'inbox.from.approval', input: object = { repository: 'acme/web' }) {
  const item = itemOf(input);
  const copy = inboxCopy(item, ((key: string) => key) as never);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <OppenheimerProvider app={app}>
        <InboxApprovalCard item={item} copy={copy} from={from} age="now" />
      </OppenheimerProvider>
    </QueryClientProvider>,
  );
}

const row = (name: string) => screen.getByRole('button', { name });

describe('InboxApprovalCard', () => {
  it('says who asks and what for, with the request in sight', () => {
    renderCard();
    expect(screen.getByRole('heading').textContent).toBe('Start a session');
    expect(screen.getByText('inbox.approval.title')).toBeTruthy();
    expect(screen.getByText('repository: acme/web')).toBeTruthy();
  });

  it('draws no box for a call with no input', () => {
    renderCard();
    expect(document.querySelector('[data-slot="approval-command"]')).toBeTruthy();
    cleanup();
    renderCard('inbox.from.approval', {});
    expect(document.querySelector('[data-slot="approval-command"]')).toBeNull();
  });

  it.each(['approve', 'deny'])('sends %s for this approval from its own row', async (decision) => {
    renderCard();
    fireEvent.click(row(`inbox.approval.${decision}`));
    await waitFor(() => expect(decideApproval).toHaveBeenCalledOnce());
    expect(decideApproval.mock.calls[0]?.slice(0, 3)).toEqual(['b-1', 'a-1', decision]);
  });

  it('opens the bot’s chat from its last row, deciding nothing', () => {
    renderCard();
    const chat = screen.getByRole('link', { name: 'inbox.approval.openChat' });
    expect(chat.getAttribute('href')).toBe('/bots/b-1');
    fireEvent.click(chat);
    expect(decideApproval).not.toHaveBeenCalled();
  });

  it.each([
    ['approve', 'approving', 'deny'],
    ['deny', 'denying', 'approve'],
  ])('marks %s on its way and holds the other', async (pressed, says, other) => {
    decideApproval.mockReturnValue(new Promise(() => {}));
    renderCard();
    fireEvent.click(row(`inbox.approval.${pressed}`));
    const busy = await screen.findByRole('button', { name: `inbox.approval.${says}` });
    expect(busy.getAttribute('aria-pressed')).toBe('true');
    expect(row(`inbox.approval.${other}`).hasAttribute('disabled')).toBe(true);
    expect(screen.getByRole('link').hasAttribute('disabled')).toBe(false);
  });

  // What breaks this: a refusal that reads as an answer taken, with no way to give it again,
  // or one drawn over a long request, off the screen of whoever pressed the row under it.
  it('says a refused answer was not taken, and offers both rows again', async () => {
    decideApproval.mockRejectedValue(
      new AppError({ code: '', message: 'refused' }, { status: 500 }),
    );
    renderCard();
    fireEvent.click(row('inbox.approval.approve'));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('inbox.card.answerFailed');
    const request = screen.getByText('repository: acme/web');
    expect(request.compareDocumentPosition(alert)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(row('inbox.approval.approve').hasAttribute('disabled')).toBe(false);
    expect(row('inbox.approval.deny').hasAttribute('disabled')).toBe(false);
  });

  it('names the projects it comes from, and not that it is an approval, which the line says', () => {
    renderCard();
    expect(screen.queryByText(/inbox\.from\.approval/)).toBeNull();
    cleanup();
    renderCard('Wallet · inbox.from.approval');
    expect(screen.getByText(/Wallet/)).toBeTruthy();
  });
});
