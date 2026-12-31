import type { BotComputerFileResponse, BotComputerResponse, HostId } from '@oppenheimer/shared';
import type { BotComputerFileMessage, BotComputerViewMessage } from '@oppenheimer/shared/protocol';

type View = Omit<BotComputerViewMessage, 'type' | 'commandId'>;

type File = Omit<BotComputerFileMessage, 'type' | 'commandId'>;

export function computerViewOf(hostId: HostId, view: View): BotComputerResponse {
  if (!view.laidOut) return emptyComputerView('not_laid_out', hostId);
  return {
    state: 'listed',
    hostId,
    entries: view.entries.map((entry) => ({ ...entry })),
    truncated: view.truncated,
    jobs: view.jobs.map((job) => ({ ...job })),
  };
}

export function emptyComputerView(
  state: Exclude<BotComputerResponse['state'], 'listed'>,
  hostId: HostId | null,
) {
  return { state, hostId, entries: [], truncated: false, jobs: [] } satisfies BotComputerResponse;
}

export function computerFileViewOf(file: File): BotComputerFileResponse {
  return { text: file.text, bytes: file.bytes, truncated: file.truncated, binary: file.binary };
}
