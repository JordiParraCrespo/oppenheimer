/**
 * The link half of a Settings write into a bot's home: which runner is sent
 * it, and what each answer means to the handler. What the runner writes is
 * `bot_home_test.go`.
 */
import 'reflect-metadata';
import { botHomeWriteSchema, type RunnerCapability } from '@oppenheimer/shared/protocol';
import { describe, expect, it, vi } from 'vitest';
import type { LinkRegistryPort, RunnerLink } from '../application/link-registry.port';
import { InProcessLinkReplies } from '../infrastructure/in-process-link-replies.adapter';
import { RelayBotHomeFilesAdapter } from '../infrastructure/relay-bot-home-files.adapter';

const HOST = 'd0c6e4f2-3041-4c5d-8e6f-70819203b4c5';
const WRITE = {
  home: 'd0c6e4f2-3041-4c5d-8e6f-70819203b4c6',
  bot: 'd0c6e4f2-3041-4c5d-8e6f-70819203b4c6',
  file: 'INSTRUCTIONS.md' as const,
  content: 'Mondays.',
  base: '',
  step: 'd0c6e4f2-3041-4c5d-8e6f-70819203b4c7',
};

function harness(capabilities: RunnerCapability[]) {
  const link = {
    hostId: HOST,
    capabilities,
    send: vi.fn().mockReturnValue(true),
  } as unknown as RunnerLink;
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
});
