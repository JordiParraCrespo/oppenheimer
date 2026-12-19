import type { BotComputerFileResponse, BotComputerResponse } from '@oppenheimer/shared';
import type { BotComputerFileMessage, BotComputerViewMessage } from '@oppenheimer/shared/protocol';

type View = Omit<BotComputerViewMessage, 'type' | 'commandId'>;
type File = Omit<BotComputerFileMessage, 'type' | 'commandId'>;

/** The Computer tab's answers, from what the home host's runner sent. */
export class BotComputerMapper {
  static toResponse(hostId: string, view: View): BotComputerResponse {
    if (!view.laidOut) return BotComputerMapper.empty('not_laid_out', hostId);
    return {
      state: 'listed',
      hostId,
      entries: view.entries.map((entry) => ({ ...entry })),
      truncated: view.truncated,
      jobs: view.jobs.map((job) => ({ ...job })),
    };
  }

  static empty(state: Exclude<BotComputerResponse['state'], 'listed'>, hostId: string | null) {
    return { state, hostId, entries: [], truncated: false, jobs: [] } satisfies BotComputerResponse;
  }

  static toFileResponse(file: File): BotComputerFileResponse {
    return { text: file.text, bytes: file.bytes, truncated: file.truncated, binary: file.binary };
  }
}
