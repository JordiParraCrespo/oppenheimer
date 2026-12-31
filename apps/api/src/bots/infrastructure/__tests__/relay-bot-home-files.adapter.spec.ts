import type { BotId, HostId } from '@oppenheimer/shared';
import { testId } from '../../../__tests__/ids.spec-support';

/**
 * The link half of a Settings write into a bot's home, and of the Computer
 * tab's look and read: which runner is sent them, and what each answer means
 * to the handler. What the runner writes and lists is `bot_home_test.go` and
 * `bot_computer_test.go`.
 */
import { runnerLinkFake } from '../../../links/__tests__/runner-link.spec-support';
import 'reflect-metadata';
import {
  botComputerLookSchema,
  botComputerReadSchema,
  botHomeWriteSchema,
  type RunnerCapability,
} from '@oppenheimer/shared/protocol';
import { describe, expect, it, vi } from 'vitest';
import type { LinkRegistryPort } from '../../../links/application/link-registry.port';
import { InProcessLinkReplies } from '../../../links/infrastructure/in-process-link-replies.adapter';
import { RelayBotHomeFilesAdapter } from '../relay-bot-home-files.adapter';

const HOST = testId<HostId>('d0c6e4f2-3041-4c5d-8e6f-70819203b4c5');
const WRITE = {
  home: 'd0c6e4f2-3041-4c5d-8e6f-70819203b4c6',
  bot: testId<BotId>('d0c6e4f2-3041-4c5d-8e6f-70819203b4c6'),
  file: 'INSTRUCTIONS.md' as const,
  content: 'Mondays.',
  base: '',
  step: 'd0c6e4f2-3041-4c5d-8e6f-70819203b4c7',
};

function harness(capabilities: RunnerCapability[]) {
  const link = runnerLinkFake({
    hostId: HOST,
    capabilities,
    send: vi.fn().mockReturnValue(true),
  });
  const links: LinkRegistryPort = {
    register: vi.fn(),
    unregister: vi.fn(),
    nextEpoch: vi.fn(),
    find: vi.fn().mockReturnValue(link),
  };
  const replies = new InProcessLinkReplies();
  return { link, replies, adapter: new RelayBotHomeFilesAdapter(links, replies) };
}

describe('RelayBotHomeFilesAdapter', () => {
  // A runner from before the write takes nothing it would answer: the
  // person would wait out the timeout on every save.
  it('sends a write only to a runner that names bot.home.write', async () => {
    const old = harness(['bot.turn', 'bot.home']);
    await expect(old.adapter.write(HOST, WRITE)).resolves.toEqual({ kind: 'not_supported' });
    expect(old.link.send).not.toHaveBeenCalled();
  });

  it('answers written for bot.home.written, no_home for a home not laid out yet, and changed for a file the bot edited', async () => {
    const current = harness(['bot.home.write']);
    const first = current.adapter.write(HOST, WRITE);
    const sent = botHomeWriteSchema.strict().parse(vi.mocked(current.link.send).mock.calls[0]?.[0]);
    current.replies.settle(HOST, {
      type: 'bot.home.written',
      commandId: sent.commandId,
      commit: 'c0ffee1',
    });
    await expect(first).resolves.toEqual({ kind: 'written' });

    const second = current.adapter.write(HOST, WRITE);
    const again = botHomeWriteSchema.parse(vi.mocked(current.link.send).mock.calls[1]?.[0]);
    current.replies.settle(HOST, {
      type: 'command.failed',
      commandId: again.commandId,
      code: 'BOTTURN_006',
    });
    await expect(second).resolves.toEqual({ kind: 'no_home' });

    const third = current.adapter.write(HOST, WRITE);
    const changed = botHomeWriteSchema.parse(vi.mocked(current.link.send).mock.calls[2]?.[0]);
    current.replies.settle(HOST, {
      type: 'command.failed',
      commandId: changed.commandId,
      code: 'BOTTURN_007',
    });
    await expect(third).resolves.toEqual({ kind: 'changed' });
  });

  // An older runner has no handler for the Computer tab's frames; sent one,
  // the tab would spin for the whole timeout.
  it('looks only on a runner that names bot.computer', async () => {
    const old = harness(['bot.home.write']);
    await expect(old.adapter.look(HOST, WRITE.home)).resolves.toEqual({ kind: 'not_supported' });
    await expect(old.adapter.read(HOST, WRITE.home, { path: 'a.md' })).resolves.toEqual({
      kind: 'not_supported',
    });
    expect(old.link.send).not.toHaveBeenCalled();
  });

  it('answers the listing without its frame fields, and a missing file or job as no_file', async () => {
    const current = harness(['bot.computer']);
    const looking = current.adapter.look(HOST, WRITE.home);
    const look = botComputerLookSchema
      .strict()
      .parse(vi.mocked(current.link.send).mock.calls[0]?.[0]);
    current.replies.settle(HOST, {
      type: 'bot.computer.view',
      commandId: look.commandId,
      laidOut: true,
      entries: [{ path: 'state/notes.md', bytes: 12, modifiedAt: '2026-12-18T10:00:00Z' }],
      truncated: false,
      jobs: [],
    });
    await expect(looking).resolves.toEqual({
      kind: 'listed',
      view: {
        laidOut: true,
        entries: [{ path: 'state/notes.md', bytes: 12, modifiedAt: '2026-12-18T10:00:00Z' }],
        truncated: false,
        jobs: [],
      },
    });

    const reading = current.adapter.read(HOST, WRITE.home, { path: 'gone.md' });
    const read = botComputerReadSchema.parse(vi.mocked(current.link.send).mock.calls[1]?.[0]);
    expect(read).toMatchObject({ path: 'gone.md' });
    expect(read).not.toHaveProperty('job');
    current.replies.settle(HOST, {
      type: 'command.failed',
      commandId: read.commandId,
      code: 'BOTTURN_013',
    });
    await expect(reading).resolves.toEqual({ kind: 'no_file' });

    // A job the host does not hold is no file too (the route's 404), not
    // the host failing (a 503 that tells the person to check it is online).
    const logging = current.adapter.read(HOST, WRITE.home, { job: 'j0123456789ab' });
    const log = botComputerReadSchema.parse(vi.mocked(current.link.send).mock.calls[2]?.[0]);
    current.replies.settle(HOST, {
      type: 'command.failed',
      commandId: log.commandId,
      code: 'BOTTURN_009',
    });
    await expect(logging).resolves.toEqual({ kind: 'no_file' });
  });
});
