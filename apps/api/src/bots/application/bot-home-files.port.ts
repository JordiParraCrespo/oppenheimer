import type { BotHomeWriteMessage } from '@oppenheimer/shared/protocol';

/** One document from Settings, for the bot's home on its host. */
export type BotHomeFileWrite = Pick<
  BotHomeWriteMessage,
  'home' | 'bot' | 'file' | 'content' | 'base' | 'step'
>;

/**
 * What became of a write: on disk (`written`), or the home not laid out yet
 * (`no_home`, its first turn seeds the file from the record), the file no
 * longer holding what Settings showed (`changed`: the bot edited it), or not
 * done.
 */
export type BotHomeFileOutcome =
  | { kind: 'written' }
  | { kind: 'no_home' }
  | { kind: 'changed' }
  | { kind: 'host_offline' }
  | { kind: 'not_supported' }
  | { kind: 'timed_out' }
  | { kind: 'failed'; code: string; detail?: string };

/** The way to a bot's home on its host, for what Settings writes there. */
export interface BotHomeFilesPort {
  write(hostId: string, change: BotHomeFileWrite): Promise<BotHomeFileOutcome>;
}
