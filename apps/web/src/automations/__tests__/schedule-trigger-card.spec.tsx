import {
  automationCreateInput,
  emptyAutomationDraft,
  type ScheduleCard,
  scheduleCard,
} from '@oppenheimer/frontend-consumer';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScheduleTriggerCard } from '../dialogs/automation-editor-dialog/editor-trigger-step/schedule-trigger-card';

/**
 * A one-time schedule's date, as the card shows it and as it is submitted.
 * What breaks this: a default a day off around a clock change, or a picked
 * date replaced by tomorrow after a look at another frequency.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { resolvedLanguage: 'en', language: 'en' },
  }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

const ZONE = 'America/New_York';
let current: ScheduleCard;

/** The editor's Trigger step: the draft outlives the card, which another step unmounts. */
function Harness({ initial }: { initial: ScheduleCard }) {
  const [card, setCard] = useState(initial);
  const [away, setAway] = useState(false);
  current = card;
  return (
    <>
      <button type="button" onClick={() => setAway(!away)}>
        other step
      </button>
      {away ? null : <ScheduleTriggerCard card={card} onChange={setCard} onRemove={() => {}} />}
    </>
  );
}

async function switchTo(from: string, to: string) {
  fireEvent.click(screen.getByRole('button', { name: `automations.frequency.${from}.label` }));
  fireEvent.click(
    await screen.findByRole('menuitemradio', {
      name: new RegExp(`automations\\.frequency\\.${to}\\.label`),
    }),
  );
}

function submitted() {
  const draft = { ...emptyAutomationDraft([], [], undefined), projectId: 'p-1', hostId: 'h-1' };
  return automationCreateInput({ ...draft, triggers: [current] }, { name: 'n', prompt: 'p' })
    ?.triggers[0];
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  // 23:30 on 7 March in New York; the clocks go forward that night.
  vi.setSystemTime(new Date('2026-03-08T04:30:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('ScheduleTriggerCard', () => {
  it('shows and submits tomorrow when switched to one-time across a clock change', async () => {
    render(<Harness initial={scheduleCard('daily', Date.now(), ZONE)} />);
    await switchTo('daily', 'once');
    expect(screen.getByRole('button', { name: /Mar 8/ })).toBeTruthy();
    expect(submitted()).toMatchObject({ frequency: 'once', date: '2026-03-08' });
  });

  it('keeps a picked date through another frequency, and sends it only with one-time', async () => {
    render(<Harness initial={scheduleCard('once', Date.now(), ZONE)} />);
    fireEvent.click(screen.getByRole('button', { name: /Mar \d/ }));
    fireEvent.click(await screen.findByRole('option', { name: '20' }));
    expect(current.date).toBe('2026-03-20');

    await switchTo('once', 'daily');
    expect(submitted()).not.toHaveProperty('date');
    expect(submitted()).not.toHaveProperty('lastDate');
    fireEvent.click(screen.getByText('other step'));
    fireEvent.click(screen.getByText('other step'));
    await switchTo('daily', 'monthly');
    await switchTo('monthly', 'once');
    expect(screen.getByRole('button', { name: /Mar 20/ })).toBeTruthy();
    expect(submitted()).toMatchObject({ frequency: 'once', date: '2026-03-20' });
  });
});
