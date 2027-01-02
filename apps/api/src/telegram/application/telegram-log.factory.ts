import type { HostId } from '@oppenheimer/shared';

export interface TelegramRefusalNotRecordedLog {
  message: 'a refused Telegram token could not be recorded';
  hostId: HostId;
  error: string;
}

/** A host refused a bot's token and its account could not be marked: named by the host, never the token. */
export function telegramRefusalNotRecordedLog(fields: {
  hostId: HostId;
  error: string;
}): TelegramRefusalNotRecordedLog {
  return {
    message: 'a refused Telegram token could not be recorded',
    hostId: fields.hostId,
    error: fields.error,
  };
}
