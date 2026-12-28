import { TelegramAccountEntity, WhatsappAccountEntity } from '@oppenheimer/frontend-consumer';
import type { OppenheimerApp } from '@oppenheimer/frontend-core';
import { OppenheimerProvider } from '@oppenheimer/frontend-core/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BotTelegramPanel } from '../screens/bot-gateways/bot-telegram-panel/bot-telegram-panel';
import { BotWhatsappPanel } from '../screens/bot-gateways/bot-whatsapp-panel/bot-whatsapp-panel';

/**
 * A bot's Telegram and WhatsApp accounts read again after they were drawn: a
 * refresh that fails says so above what was last read. What breaks this: a
 * bot that answers on no account returned its "none" line before the alert,
 * so an account connected since looked as if it did not exist. "None" is
 * also accounts that do not qualify: a Telegram bot another bot answers on, a
 * WhatsApp number with no confirmed owner.
 */

vi.mock('react-i18next', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-i18next')>()),
  useTranslation: () => ({
    t: (key: string, values?: { name?: string }) => (values?.name ? `${key} ${values.name}` : key),
  }),
}));

vi.mock('../screens/bot-gateways/bot-whatsapp-panel/bot-whatsapp-number', () => ({
  BotWhatsappNumber: ({ account }: { account: WhatsappAccountEntity }) => <p>{account.label}</p>,
}));

const findAccounts = vi.fn<() => Promise<unknown[]>>();

/** A failure the server answered, so the alert says the section's own sentence. */
const refused = Object.assign(new Error('failed'), { status: 500 });

const kernel = {
  errors: { capture: () => {} },
  container: {
    get: () => ({
      findAccounts,
      findAll: async () => [],
      findEvery: async () => ({ items: [], stoppedShort: null }),
    }),
  },
} as unknown as OppenheimerApp;

const telegram = (answeringBotId: string) =>
  new TelegramAccountEntity(
    't-1',
    'host',
    'Shop',
    'connected',
    true,
    '1',
    'shop_bot',
    null,
    null,
    '2026-12-01T09:00:00Z',
    answeringBotId,
  );

const whatsapp = (ownerNumber: string | null) =>
  new WhatsappAccountEntity(
    'w-1',
    'host',
    'Spare',
    'connected',
    true,
    null,
    null,
    null,
    null,
    null,
    '2026-12-01T09:00:00Z',
    null,
    ownerNumber,
  );

function draw(panel: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <OppenheimerProvider app={kernel}>{panel}</OppenheimerProvider>
    </QueryClientProvider>,
  );
  return () => act(() => client.refetchQueries());
}

beforeEach(() => {
  findAccounts.mockReset();
});
afterEach(cleanup);

const G = 'bots.settings.gateways';
const TELEGRAM = { panel: <BotTelegramPanel botId="b-1" />, failed: `${G}.telegramFailed` };
const WHATSAPP = { panel: <BotWhatsappPanel botId="b-1" />, failed: `${G}.whatsappFailed` };

describe('a bot’s gateways when a refresh fails', () => {
  it.each([
    ['no Telegram bot', TELEGRAM, [], `${G}.noTelegram`],
    ['a Telegram bot another bot answers on', TELEGRAM, [telegram('b-2')], `${G}.noTelegram`],
    ['its Telegram bot', TELEGRAM, [telegram('b-1')], `${G}.telegramTitle @shop_bot`],
    ['no WhatsApp number', WHATSAPP, [], `${G}.noWhatsapp`],
    ['a number with no confirmed owner', WHATSAPP, [whatsapp(null)], `${G}.noWhatsapp`],
    ['a number it can answer on', WHATSAPP, [whatsapp('+34600111222')], 'Spare'],
  ])(
    'says so over %s, keeps it, and clears once a refresh answers',
    async (_, gateway, accounts, kept) => {
      findAccounts.mockResolvedValue(accounts);
      const refresh = draw(gateway.panel);
      expect(await screen.findByText(kept)).toBeTruthy();
      expect(screen.queryByText(gateway.failed)).toBeNull();

      findAccounts.mockRejectedValue(refused);
      await refresh();
      expect(await screen.findByText(gateway.failed)).toBeTruthy();
      expect(screen.getByText(kept)).toBeTruthy();

      findAccounts.mockResolvedValue(accounts);
      await refresh();
      await waitFor(() => expect(screen.queryByText(gateway.failed)).toBeNull());
      expect(screen.getByText(kept)).toBeTruthy();
    },
  );

  it.each([
    ['Telegram', TELEGRAM, `${G}.noTelegram`],
    ['WhatsApp', WHATSAPP, `${G}.noWhatsapp`],
  ])('leaves a first %s failure to the panel, with Try again', async (_, gateway, empty) => {
    findAccounts.mockRejectedValue(refused);
    draw(gateway.panel);
    expect(await screen.findByText(gateway.failed)).toBeTruthy();
    expect(screen.queryByText(empty)).toBeNull();

    findAccounts.mockResolvedValue([]);
    fireEvent.click(screen.getByRole('button', { name: 'common.retry' }));
    expect(await screen.findByText(empty)).toBeTruthy();
  });
});
