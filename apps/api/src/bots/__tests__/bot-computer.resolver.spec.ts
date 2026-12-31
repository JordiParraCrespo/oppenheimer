import { newId } from '@oppenheimer/backend-ddd';
import type { HostId, OrganizationId, UserId } from '@oppenheimer/shared';
import { NOW } from './bot-clock.spec-support';
/**
 * The Computer tab's reads of a bot's home: which bots are asked of a host at
 * all, what a host that cannot answer reads as, and which reads are refused
 * before anything is sent. What the link carries is
 * `relay-bot-home-files.adapter.spec.ts`; what the runner lists and reads is
 * `bot_computer_test.go`.
 */

import type { AccessScope } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import { Some } from 'oxide.ts';
import type { HostAccessPort } from '../../hosts/application/access/host-access.port';
import { BotLookupResolver } from '../application/bot-lookup.resolver';
import { BotComputerResolver } from '../application/home/bot-computer.resolver';
import type { BotHomeFilesPort } from '../application/home/bot-home-files.port';
import type { BotRepositoryPort } from '../database/bot.repository.port';
import { BotEntity } from '../domain/bot.entity';
import { botRepositoryFake } from './bots-ports.spec-support';

const userId = newId<UserId>();
const organizationId = newId<OrganizationId>();
const HOST = newId<HostId>();
const scope: AccessScope = {
  userId,
  organizationId,
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

const VIEW = {
  laidOut: true,
  entries: [{ path: 'projects/', bytes: 0, modifiedAt: '2026-12-18T10:00:00Z' }],
  truncated: false,
  jobs: [],
};

function setup(options: { onHost: boolean; hostRefused?: boolean }) {
  const bot = BotEntity.createNew({
    organizationId,
    createdByUserId: userId,
    name: 'Ana',
    description: '',
    avatarColor: 'mint',
    groupId: null,
    homeHostId: options.onHost ? HOST : null,
    provider: 'anthropic',
  });
  if (options.onHost) bot.edit({ runtime: 'host' }, NOW);
  const bots = {
    findOneById: vi.fn<BotRepositoryPort['findOneById']>(async () => Some(bot)),
  } satisfies Pick<BotRepositoryPort, 'findOneById'>;
  const hosts = {
    assertUsable: vi.fn<HostAccessPort['assertUsable']>(async () => {
      if (options.hostRefused)
        throw new AppError({ code: 'HOSTS_001', message: 'Host not found', httpStatus: 404 });
      return { probedTools: null };
    }),
  } satisfies HostAccessPort;
  const homes = {
    write: vi.fn<BotHomeFilesPort['write']>(),
    look: vi.fn<BotHomeFilesPort['look']>(async () => ({ kind: 'listed', view: VIEW })),
    read: vi.fn<BotHomeFilesPort['read']>(async () => ({
      kind: 'read',
      file: { text: 'hi', bytes: 2, truncated: false, binary: false },
    })),
  } satisfies BotHomeFilesPort;
  const resolver = new BotComputerResolver(
    new BotLookupResolver(botRepositoryFake(bots)),
    hosts,
    homes,
  );
  return { bot, hosts, homes, resolver };
}

describe('BotComputerResolver', () => {
  it('answers not_on_host for a bot whose turns run in the cloud, and asks no host', async () => {
    const { bot, homes, resolver } = setup({ onHost: false });
    await expect(resolver.look(scope, bot.id)).resolves.toMatchObject({
      state: 'not_on_host',
      entries: [],
    });
    await expect(resolver.read(scope, bot.id, { path: 'a.md' })).rejects.toMatchObject({
      code: 'BOTS_055',
    });
    expect(homes.look).not.toHaveBeenCalled();
    expect(homes.read).not.toHaveBeenCalled();
  });

  // A bot that kept its home on a host the person was since unpaired from
  // must not be readable through the bot.
  it('reads nothing from a home host the caller may no longer use', async () => {
    const { bot, homes, resolver } = setup({ onHost: true, hostRefused: true });
    await expect(resolver.look(scope, bot.id)).rejects.toMatchObject({ code: 'HOSTS_001' });
    await expect(resolver.read(scope, bot.id, { path: 'a.md' })).rejects.toMatchObject({
      code: 'HOSTS_001',
    });
    expect(homes.look).not.toHaveBeenCalled();
    expect(homes.read).not.toHaveBeenCalled();
  });

  it('asks the home by the bot’s lowercased id, and draws a home not laid out and an offline host as states', async () => {
    const { bot, homes, resolver } = setup({ onHost: true });
    await expect(resolver.look(scope, bot.id)).resolves.toMatchObject({
      state: 'listed',
      hostId: HOST,
      entries: VIEW.entries,
    });
    expect(homes.look).toHaveBeenCalledWith(HOST, bot.id.toLowerCase());

    homes.look.mockResolvedValueOnce({ kind: 'listed', view: { ...VIEW, laidOut: false } });
    await expect(resolver.look(scope, bot.id)).resolves.toMatchObject({
      state: 'not_laid_out',
      entries: [],
    });
    homes.look.mockResolvedValueOnce({ kind: 'host_offline' });
    await expect(resolver.look(scope, bot.id)).resolves.toMatchObject({ state: 'host_offline' });
    homes.look.mockResolvedValueOnce({ kind: 'timed_out' });
    await expect(resolver.look(scope, bot.id)).rejects.toMatchObject({
      code: 'BOTS_056',
      extensions: { reason: 'timed_out' },
      reported: false,
    });
    // The host answered and the read failed: that may be the runner's bug.
    homes.look.mockResolvedValueOnce({ kind: 'failed', code: 'RUNNER_500' });
    await expect(resolver.look(scope, bot.id)).rejects.toMatchObject({
      code: 'BOTS_056',
      reported: true,
    });
  });

  it('answers BOTS_055 for a file gone from the home, and refuses a job id of another shape before asking', async () => {
    const { bot, homes, resolver } = setup({ onHost: true });
    homes.read.mockResolvedValueOnce({ kind: 'no_file' });
    await expect(resolver.read(scope, bot.id, { path: 'gone.md' })).rejects.toMatchObject({
      code: 'BOTS_055',
    });
    await expect(resolver.read(scope, bot.id, { job: '../../etc' })).rejects.toMatchObject({
      code: 'BOTS_055',
    });
    expect(homes.read).toHaveBeenCalledTimes(1);
    homes.read.mockResolvedValueOnce({ kind: 'host_offline' });
    await expect(resolver.read(scope, bot.id, { job: 'j0123456789ab' })).rejects.toMatchObject({
      code: 'BOTS_056',
      extensions: { reason: 'host_offline' },
      reported: false,
    });
  });
});
