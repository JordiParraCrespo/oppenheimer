import { CalendarEventEntity } from '@oppenheimer/frontend-consumer';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventDialog } from '../dialogs/event/event';
import { EventEditor } from '../dialogs/event/event-editor';
import { eventChangesOf, eventValues } from '../dialogs/event/lib/event-changes';
import { SavedEventEditor } from '../dialogs/event/saved-event-editor';

/**
 * An event left open while someone else edits it. Regressions: a refetch reset
 * what was typed, and Save sent the whole form, which put the old notes and
 * hours back.
 */

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}));

const { mutate, navigate, state } = vi.hoisted(() => ({
  mutate: vi.fn(),
  navigate: vi.fn(),
  state: { rows: [] as unknown[], search: {} },
}));
vi.mock('@tanstack/react-router', () => ({
  getRouteApi: () => ({ useSearch: () => state.search, useNavigate: () => navigate }),
}));
vi.mock('../hooks/use-calendar-view', () => ({
  useCalendarView: () => ({ today: '2026-12-24' }),
}));
vi.mock('@oppenheimer/frontend-core/react', async (original) => ({
  ...(await original<typeof import('@oppenheimer/frontend-core/react')>()),
  useErrorMessage: () => () => null,
}));
vi.mock('@oppenheimer/frontend-consumer/react', () => {
  const writer = () => ({ mutate, isPending: false, error: null });
  return {
    useSuspenseCalendarEvents: (_range: unknown, select: (rows: unknown[]) => unknown) => ({
      data: select(state.rows),
      error: null,
    }),
    useCreateCalendarEvent: writer,
    useUpdateCalendarEvent: writer,
    useDeleteCalendarEvent: writer,
    useVoiceDictation: () => ({ available: false, transcribe: async () => null }),
  };
});

const event = ({ notes = 'Old', start = '09:00', end = '10:00' } = {}) =>
  new CalendarEventEntity(
    'e-1',
    'personal',
    'Standup',
    notes,
    '2026-12-24',
    false,
    start,
    end,
    true,
    null,
  );
const title = () => screen.getByLabelText<HTMLInputElement>('calendar.event.title');
const save = () => fireEvent.click(screen.getByText('calendar.event.save'));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  state.search = {};
});

describe('Edit event, saved', () => {
  it('keeps what was typed over a refetch, and sends only that', async () => {
    const { rerender } = render(<EventEditor event={event()} />);
    fireEvent.change(title(), { target: { value: 'Standup, moved' } });
    rerender(<EventEditor event={event({ notes: 'New', start: '14:00', end: '15:00' })} />);
    expect(title().value).toBe('Standup, moved');

    save();
    await waitFor(() =>
      expect(mutate).toHaveBeenCalledWith({ id: 'e-1', input: { title: 'Standup, moved' } }),
    );
  });

  it('keeps the form when the event is moved out of the days shown', () => {
    state.rows = [event()];
    const { rerender } = render(<SavedEventEditor eventId="e-1" onDelete={vi.fn()} />);
    fireEvent.change(title(), { target: { value: 'Standup, mine' } });
    state.rows = [];
    rerender(<SavedEventEditor eventId="e-1" onDelete={vi.fn()} />);
    expect(title().value).toBe('Standup, mine');
  });

  it('keeps the hours picked here when the event became all day elsewhere, and saves them', async () => {
    const allDay = new CalendarEventEntity(
      'e-1',
      'personal',
      'Standup',
      'Old',
      '2026-12-24',
      true,
      null,
      null,
      true,
      null,
    );
    const { rerender } = render(<EventEditor event={allDay} />);
    fireEvent.click(screen.getByRole('checkbox'));
    rerender(<EventEditor event={event({ start: '14:00', end: '15:00' })} />);
    rerender(<EventEditor event={allDay} />);
    save();
    await waitFor(() =>
      expect(mutate).toHaveBeenCalledWith({
        id: 'e-1',
        input: { allDay: false, startTime: '09:00', endTime: '10:00' },
      }),
    );
  });

  it('closes without a request when nothing was changed', async () => {
    render(<EventEditor event={event()} />);
    save();
    await waitFor(() => expect(navigate).toHaveBeenCalled());
    expect(mutate).not.toHaveBeenCalled();
  });

  it('sends the hours together, so a new end never lands beside a start moved meanwhile', () => {
    expect(eventChangesOf(event(), { ...eventValues(event()), endTime: '11:00' })).toEqual({
      allDay: false,
      startTime: '09:00',
      endTime: '11:00',
    });
  });
});

/** Regression: the confirm opened over the form, two modals and two scrims deep. */
describe('Edit event, Delete pressed', () => {
  it('asks in place of the form, and Cancel brings back what was typed', async () => {
    state.rows = [event()];
    state.search = { event: 'e-1' };
    render(<EventDialog />);
    fireEvent.change(title(), { target: { value: 'Standup, mine' } });
    fireEvent.click(screen.getByRole('button', { name: 'calendar.event.delete' }));

    const confirm = await screen.findByRole('alertdialog');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(within(confirm).getByRole('button', { name: 'common.cancel' }));

    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(title().value).toBe('Standup, mine');
    expect(mutate).not.toHaveBeenCalled();
  });
});
