import { BotMemoryFactEntity } from '@oppenheimer/frontend-consumer';
import { activeAccountStore } from '@oppenheimer/frontend-core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { BotMemoryPaper } from '../screens/bot-chat/bot-chat-pane/bot-file-editor/bot-memory-editor/bot-memory-paper';
import { useMemoryDraft } from '../screens/bot-chat/bot-chat-pane/bot-file-editor/bot-memory-editor/hooks/use-memory-draft';
import { useMemoryLines } from '../screens/bot-chat/bot-chat-pane/bot-file-editor/bot-memory-editor/hooks/use-memory-lines';

/**
 * A keystroke draws the line it is typed in and no other, with two hundred on
 * screen. The React Compiler keeps the handlers, so this runs with it on: a
 * rest prop or a row handed down whole in `BotMemoryLine`, or a handler that
 * reads the rows of its render, would draw them all again.
 */

const drawn = vi.hoisted(() => vi.fn());

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { resolvedLanguage: 'en' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

vi.mock('@oppenheimer/design-system-web', async (importOriginal) => {
  const kit = await importOriginal<typeof import('@oppenheimer/design-system-web')>();
  return {
    ...kit,
    FileEditorLine: (props: Parameters<typeof kit.FileEditorLine>[0]) => {
      drawn(props.value);
      return <kit.FileEditorLine {...props} />;
    },
  };
});

const saving = vi.hoisted(() => ({
  save: { error: null, reset: () => {}, mutateAsync: async () => [] },
  saving: false,
  lastRead: () => undefined,
}));
const reload = vi.hoisted(() => async () => []);

vi.mock('@oppenheimer/frontend-consumer/react', () => ({
  useBotMemorySave: () => saving,
  useReloadBotMemory: () => reload,
}));

activeAccountStore.setState({ accountId: 'account-1' });
afterEach(cleanup);

const DAY = new Date('2026-12-30T09:00:00Z');
const facts = ['One', 'Two', 'Three'].map(
  (content) =>
    new BotMemoryFactEntity(content, content, 'bot', 'profile', 'bot', 'bot-1', DAY, DAY),
);

function Paper() {
  const memory = useMemoryDraft('bot-1', facts);
  const lines = useMemoryLines(memory, 'bot-1');
  return (
    <BotMemoryPaper
      botId="bot-1"
      botName="Juno"
      rows={memory.rows}
      outdated={memory.outdated}
      lines={lines}
    />
  );
}

it('draws only the line that is typed in', () => {
  render(<Paper />);
  const [first] = screen.getAllByRole<HTMLTextAreaElement>('textbox');
  if (!first) throw new Error('no line');
  first.focus();
  fireEvent.change(first, { target: { value: 'One m' } });
  drawn.mockClear();
  fireEvent.change(first, { target: { value: 'One mo' } });
  expect(drawn.mock.calls.flat()).toEqual(['One mo']);
});
