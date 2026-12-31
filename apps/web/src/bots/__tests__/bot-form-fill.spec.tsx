import { botFormSpecSchema } from '@oppenheimer/shared/schemas/bot';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BotFormFill } from '../bot-chat-body/bot-form-card/bot-form-fill';

/**
 * A bot's form as the person fills it. What breaks this: a form that sends
 * with a required field blank or a number out of its bounds (the API would
 * refuse it, after the person waited); a mistake said in Zod's English
 * instead of through the translated keys; a number sent as words, or a blank
 * sent as `''` instead of nothing; the bot's own word for the button lost.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({
    t: (key: string, values?: { name?: string }) => [key, values?.name].filter(Boolean).join('|'),
  }),
}));

const SPEC = botFormSpecSchema.parse({
  title: 'Release details',
  fields: [
    { id: 'version', kind: 'text', label: 'Version', required: true },
    { id: 'replicas', kind: 'number', label: 'Replicas', min: 1, max: 5, default: 2 },
    { id: 'contact', kind: 'email', label: 'Contact' },
    { id: 'notes', kind: 'textarea', label: 'Notes' },
  ],
  submitLabel: 'Cut it',
});

afterEach(cleanup);

function fill(label: string, value: string) {
  const input = screen.getByLabelText(new RegExp(`^${label}`));
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}

describe('BotFormFill', () => {
  it('says who asks, and which fields may be left blank', () => {
    render(
      <BotFormFill
        name="Release Bot"
        spec={SPEC}
        inFlight={null}
        onSubmit={vi.fn()}
        onDismiss={vi.fn()}
      />,
    );
    expect(screen.getByText('bots.chat.form.asks|Release Bot')).toBeTruthy();
    const optional = 'bots.chat.form.optional';
    expect(
      screen.getByLabelText<HTMLInputElement>(/^Version/).labels?.[0].textContent,
    ).not.toContain(optional);
    expect(screen.getByLabelText<HTMLInputElement>(/^Replicas/).labels?.[0].textContent).toContain(
      optional,
    );
  });

  it('is titled by the form, says what the bot said, and offers Send where it named no button', () => {
    render(
      <BotFormFill
        name="Release Bot"
        spec={{ ...SPEC, description: 'Before I tag it.', submitLabel: null }}
        inFlight={null}
        onSubmit={vi.fn()}
        onDismiss={vi.fn()}
      />,
    );
    expect(screen.getByText('Release details')).toBeTruthy();
    expect(screen.getByText('Before I tag it.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'bots.chat.form.submit' })).toBeTruthy();
  });

  // What breaks this: Not now drawn as sending, or a second answer taken over the first.
  it('marks what was pressed as on its way and holds the other', () => {
    const card = (inFlight: 'submit' | 'dismiss') => (
      <BotFormFill
        name="Release Bot"
        spec={SPEC}
        inFlight={inFlight}
        onSubmit={vi.fn()}
        onDismiss={vi.fn()}
      />
    );
    const { rerender } = render(card('dismiss'));
    const dismiss = screen.getByRole('button', { name: 'bots.chat.form.dismissing' });
    expect(dismiss.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('button', { name: 'Cut it' }).hasAttribute('disabled')).toBe(true);
    rerender(card('submit'));
    expect(dismiss.getAttribute('aria-busy')).toBeNull();
    expect(dismiss.hasAttribute('disabled')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Cut it' })).toBeNull();
  });

  it('says what is wrong where it is, in translated words, and sends nothing', async () => {
    const onSubmit = vi.fn();
    render(
      <BotFormFill
        name="Release Bot"
        spec={SPEC}
        inFlight={null}
        onSubmit={onSubmit}
        onDismiss={vi.fn()}
      />,
    );
    fill('Replicas', '9');
    fill('Contact', 'not an address');
    fireEvent.click(screen.getByRole('button', { name: 'Cut it' }));
    await waitFor(() => expect(screen.getByText('validation.required')).toBeTruthy());
    expect(screen.getByText('validation.max')).toBeTruthy();
    expect(screen.getByText('validation.email')).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  // What breaks this: a choice left blank that looks filled in, as its box has no mark of its own.
  it('marks a required choice left blank', async () => {
    render(
      <BotFormFill
        name="Release Bot"
        spec={botFormSpecSchema.parse({
          title: 'Release',
          fields: [
            {
              id: 'channel',
              kind: 'select',
              label: 'Channel',
              options: ['beta', 'stable'],
              required: true,
            },
          ],
        })}
        inFlight={null}
        onSubmit={vi.fn()}
        onDismiss={vi.fn()}
      />,
    );
    const marked = () => document.querySelector('[data-slot="form-panel-field"][data-invalid]');
    expect(marked()).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'bots.chat.form.submit' }));
    await waitFor(() => expect(marked()?.textContent).toContain('Channel'));
  });

  it('sends a value per field: a number as a number, a blank as nothing', async () => {
    const onSubmit = vi.fn();
    render(
      <BotFormFill
        name="Release Bot"
        spec={SPEC}
        inFlight={null}
        onSubmit={onSubmit}
        onDismiss={vi.fn()}
      />,
    );
    fill('Version', '  v2.4.0 ');
    fireEvent.click(screen.getByRole('button', { name: 'Cut it' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit).toHaveBeenLastCalledWith({
      version: 'v2.4.0',
      replicas: 2,
      contact: null,
      notes: null,
    });
  });

  it('declines with Not now', () => {
    const onDismiss = vi.fn();
    render(
      <BotFormFill
        name="Release Bot"
        spec={SPEC}
        inFlight={null}
        onSubmit={vi.fn()}
        onDismiss={onDismiss}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'bots.chat.form.dismiss' }));
    expect(onDismiss).toHaveBeenCalled();
  });
});
