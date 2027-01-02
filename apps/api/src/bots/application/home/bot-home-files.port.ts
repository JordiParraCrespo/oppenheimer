import type { HostId } from '@oppenheimer/shared';
import type {
  BotComputerFileMessage,
  BotComputerViewMessage,
  BotHomeWriteMessage,
} from '@oppenheimer/shared/protocol';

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

/** Why the host could not answer a look or a read. */
export type BotComputerUnreachable =
  | { kind: 'host_offline' }
  | { kind: 'not_supported' }
  | { kind: 'timed_out' }
  | { kind: 'failed'; code: string; detail?: string };

/** What the bot keeps in its home, and its jobs, as the host listed them. */
export type BotComputerLookOutcome =
  | { kind: 'listed'; view: Omit<BotComputerViewMessage, 'type' | 'commandId'> }
  | BotComputerUnreachable;

/** One file of the home or one job's log: `path` or `job`, never both. */
export type BotComputerReadTarget = { path: string } | { job: string };

/** A file read from the home, the file missing (`no_file`), or not read. */
export type BotComputerReadOutcome =
  | { kind: 'read'; file: Omit<BotComputerFileMessage, 'type' | 'commandId'> }
  | { kind: 'no_file' }
  | BotComputerUnreachable;

/**
 * The way to a bot's home on its host: what Settings writes there, and what
 * the Computer tab looks at.
 */
export interface BotHomeFilesPort {
  write(hostId: HostId, change: BotHomeFileWrite): Promise<BotHomeFileOutcome>;
  look(hostId: HostId, home: string): Promise<BotComputerLookOutcome>;
  read(
    hostId: HostId,
    home: string,
    target: BotComputerReadTarget,
  ): Promise<BotComputerReadOutcome>;
}
