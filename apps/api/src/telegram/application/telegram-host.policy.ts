import type { HostId } from '@oppenheimer/shared';
import type { TelegramDevicePort } from './telegram-device.port';
import { TelegramHostOfflineError, TelegramHostUnsupportedError } from './telegram-errors.factory';

/** Refuses a host that cannot be handed a Telegram bot now: offline, or its runner too old. */
export function requireTelegramHost(device: TelegramDevicePort, hostId: HostId): void {
  const reach = device.reach(hostId);
  if (reach === 'offline') throw new TelegramHostOfflineError();
  if (reach === 'unsupported') throw new TelegramHostUnsupportedError();
}
