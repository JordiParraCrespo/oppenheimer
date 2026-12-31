import { BotDocumentEntity } from '@oppenheimer/frontend-consumer';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BotMemoryCard } from '../components/bot-memory-card';
import { BotSoulCard } from '../components/bot-soul-card';

/**
 * The covers of a bot's soul and memory. What breaks this: an empty one that
 * reads as written, a wrong count, or the date of a change that was not the last.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({
    t: (key: string, { count }: { count?: number } = {}) =>
      count === undefined ? key : `${key} ${count}`,
    i18n: { resolvedLanguage: 'en' },
  }),
}));

const changed = (date: string) => ({ updatedAt: new Date(`${date}T12:00:00Z`) });
const soul = (content: string) =>
  new BotDocumentEntity('soul', content, 2, 'user', new Date('2026-12-07T12:00:00Z'));

afterEach(cleanup);

describe('BotMemoryCard', () => {
  it('counts the facts and dates the last change, wherever it is in the list', () => {
    const facts = [changed('2026-12-01'), changed('2026-12-30'), changed('2026-12-02')];
    render(<BotMemoryCard facts={facts} />);
    expect(screen.getByText('bots.settings.profile.keepsakes.memoryCaption 3')).toBeTruthy();
    expect(screen.getByText('Dec 30, 2026')).toBeTruthy();
  });

  it('says that there is nothing yet, and nothing at all before it is read', () => {
    render(<BotMemoryCard facts={[]} />);
    expect(screen.getByText('bots.settings.profile.keepsakes.blank')).toBeTruthy();
    cleanup();
    render(<BotMemoryCard />);
    expect(screen.queryByText(/blank|memoryCaption/)).toBeNull();
  });
});

describe('BotSoulCard', () => {
  it('tells a written soul, with its date, from an empty one', () => {
    render(<BotSoulCard soul={soul('You are Juno.')} />);
    expect(screen.getByText('bots.settings.profile.keepsakes.soulCaption')).toBeTruthy();
    expect(screen.getByText('Dec 7, 2026')).toBeTruthy();
    cleanup();
    render(<BotSoulCard soul={soul('')} />);
    expect(screen.getByText('bots.settings.profile.keepsakes.blank')).toBeTruthy();
  });
});
