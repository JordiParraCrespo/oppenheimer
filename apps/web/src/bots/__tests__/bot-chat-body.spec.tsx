import { botEntity } from '@oppenheimer/frontend-consumer/testing';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { BotChatBody } from '../bot-chat-body/bot-chat-body';

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useBotDocuments: () => undefined,
  useUpdateBotOptimistically: () => ({ mutate: () => undefined, error: null }),
}));
vi.mock('../hooks/use-bot-unread', () => ({ useClearBotUnreadOnOpen: () => undefined }));
vi.mock('../bot-chat-body/hooks/use-keyed-provider', () => ({ useKeyedProvider: () => undefined }));
vi.mock('../bot-chat-body/hooks/use-read-bot-on-open', () => ({
  useReadBotOnOpen: () => undefined,
}));
vi.mock('../bot-chat-body/bot-chat-scroller', () => ({ BotChatScroller: () => null }));
vi.mock('../bot-chat-body/bot-approval-card/bot-approval-card', () => ({
  BotApprovalCard: () => null,
}));
vi.mock('../bot-chat-body/bot-form-card/bot-form-card', () => ({ BotFormCard: () => null }));
vi.mock('../bot-composer/bot-composer', () => ({ BotComposer: () => null }));
vi.mock('../bot-chat-body/bot-question-card', () => ({
  BotQuestionCard: () => <p>a card</p>,
}));

afterEach(cleanup);

/**
 * A card leaves room for the bot's face only where there is one. What breaks
 * this: a card in the chat beside a session, whose options scroll in a box
 * made short for a face that is not there.
 */
it.each([
  ['under the face', <p key="face">face</p>, true],
  ['with no face over the chat', undefined, false],
])('gives a card %s its height', (_where, head, shorter) => {
  render(<BotChatBody bot={botEntity()} toolCallsShown dropsOn="box" head={head} />);
  expect(!!screen.getByText('a card').closest('[class*="--decision-around"]')).toBe(shorter);
});
