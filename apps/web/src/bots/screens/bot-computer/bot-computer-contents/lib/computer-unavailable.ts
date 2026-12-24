import type { BotComputerResponse } from '@oppenheimer/shared/schemas/bot-computer';

/** Every state of the Computer tab but a listing. */
export type ComputerUnavailableState = Exclude<BotComputerResponse['state'], 'listed'>;

/** What the person does next: open Home host, open the chat, or ask the host again. */
export type ComputerUnavailableAction = 'homeHost' | 'chat' | 'refresh';

/**
 * What the Computer tab says for each state it cannot list, under
 * `bots.settings.computer.*`, and the next step it offers. A new state is a
 * row here; the section draws whichever row it gets.
 */
export const COMPUTER_UNAVAILABLE = {
  not_on_host: { title: 'notOnHost', body: 'notOnHostBody', action: 'homeHost' },
  not_laid_out: { title: 'notLaidOut', body: 'notLaidOutBody', action: 'chat' },
  host_offline: { title: 'hostOffline', body: 'hostOfflineBody', action: 'refresh' },
  not_supported: { title: 'notSupported', body: 'notSupportedBody', action: 'refresh' },
} as const satisfies Record<
  ComputerUnavailableState,
  { title: string; body: string; action: ComputerUnavailableAction }
>;
