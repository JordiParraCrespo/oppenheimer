import {
  ApprovalPanel,
  DecisionChoices,
  InboxDeck,
  InboxMessageActions,
  inboxDeckAnswer,
} from '@oppenheimer/design-system-web';
import { cleanup, render } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

/**
 * The digit a person presses on the deck is the answer that wears it, in the
 * order the card draws them: a session's choices first, in the agent's order,
 * then the answer rows, so 1 on a permission is always its first option and
 * Open session comes after them. A disabled answer takes no press.
 */
afterEach(cleanup);

const Session = (props: ComponentProps<'a'>) => <a {...props} href="/s" />;

const deck = (body: ReactNode) =>
  render(<InboxDeck data-testid="deck">{body}</InboxDeck>).getByTestId('deck');

describe('inboxDeckAnswer', () => {
  it('numbers the answers in the order the card draws them, the main one first', () => {
    const root = deck(
      <InboxMessageActions>
        <button type="button">Approve</button>
        <button type="button">Deny</button>
      </InboxMessageActions>,
    );
    expect(inboxDeckAnswer(root, 1)?.textContent).toBe('Approve');
    expect(inboxDeckAnswer(root, 2)?.textContent).toBe('Deny');
    expect(inboxDeckAnswer(root, 3)).toBeNull();
  });

  it("numbers a session's choices in the agent's order, then Open session", () => {
    const root = deck(
      <DecisionChoices
        choices={[{ label: 'Yes' }, { label: 'No' }, { label: 'Open', render: <Session /> }]}
        onChoose={() => {}}
      />,
    );
    expect(inboxDeckAnswer(root, 1)?.textContent).toBe('1Yes');
    expect(inboxDeckAnswer(root, 2)?.textContent).toBe('2No');
    expect(inboxDeckAnswer(root, 3)?.textContent).toBe('3Open');
    expect(inboxDeckAnswer(root, 4)).toBeNull();
  });

  // What breaks this: a digit pressed over a chat opened on the card approves a call there,
  // under a row that says Y.
  it('leaves out the answers of a chat opened on the card', () => {
    const root = deck(
      <>
        <InboxMessageActions>
          <button type="button">Hide chat</button>
        </InboxMessageActions>
        <ApprovalPanel
          title="Run it?"
          choices={[{ label: 'Approve', shortcut: 'Y' }]}
          onChoose={() => {}}
        />
      </>,
    );
    expect(inboxDeckAnswer(root, 1)?.textContent).toBe('Hide chat');
    expect(inboxDeckAnswer(root, 2)).toBeNull();
  });

  it('presses nothing for a disabled answer', () => {
    const root = deck(
      <InboxMessageActions>
        <button type="button" disabled>
          Send answers
        </button>
      </InboxMessageActions>,
    );
    expect(inboxDeckAnswer(root, 1)).toBeNull();
  });
});
