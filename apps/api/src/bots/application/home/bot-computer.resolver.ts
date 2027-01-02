import { Inject, Injectable } from '@nestjs/common';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import type { BotComputerFileResponse, BotComputerResponse, BotId } from '@oppenheimer/shared';
import type { HostAccessPort } from '../../../hosts/application/access/host-access.port';
import { HOST_ACCESS } from '../../../hosts/hosts.di-tokens';
import { BOT_HOME_FILES } from '../../bots.di-tokens';
import { botDocumentsOnHost, botHomeName } from '../../domain/home/bot-home.policy';
import { BotHomeFileNotFoundError, BotHomeNotReadableError } from '../bot-errors.factory';
import { BotLookupResolver } from '../bot-lookup.resolver';
import { computerFileViewOf, computerViewOf, emptyComputerView } from './bot-computer-view.factory';
import type { BotComputerReadTarget, BotHomeFilesPort } from './bot-home-files.port';

const JOB_ID = /^j[0-9a-f]{12}$/;

/**
 * The Computer tab's reads of a bot's home, asked of its home host's runner
 * now: the bot through the caller's scope, then the host through
 * `assertUsable`, so a home on a host the caller may no longer use is not
 * read. A host that cannot be asked is a state the tab draws when listing,
 * and `BOTS_056` when reading one file, which the tab only offers from a list.
 */
@Injectable()
export class BotComputerResolver {
  constructor(
    private readonly lookup: BotLookupResolver,
    @Inject(HOST_ACCESS) private readonly hosts: HostAccessPort,
    @Inject(BOT_HOME_FILES) private readonly homes: BotHomeFilesPort,
  ) {}

  async look(scope: AccessScope, botId: BotId): Promise<BotComputerResponse> {
    const home = await this.home(scope, botId);
    if (!home.hostId) return emptyComputerView('not_on_host', null);
    const outcome = await this.homes.look(home.hostId, home.name);
    switch (outcome.kind) {
      case 'listed':
        return computerViewOf(home.hostId, outcome.view);
      case 'host_offline':
      case 'not_supported':
        return emptyComputerView(outcome.kind, home.hostId);
      case 'timed_out':
        throw hostUnavailable(outcome.kind);
      case 'failed':
        throw unreadable(outcome.kind, outcome.detail);
    }
  }

  async read(
    scope: AccessScope,
    botId: BotId,
    target: BotComputerReadTarget,
  ): Promise<BotComputerFileResponse> {
    // The link refuses a job id of another shape; one never matches a job either.
    if ('job' in target && !JOB_ID.test(target.job)) {
      throw new BotHomeFileNotFoundError({ detail: `No job ${target.job}` });
    }
    const home = await this.home(scope, botId);
    if (!home.hostId) {
      throw new BotHomeFileNotFoundError({
        detail: 'The bot’s turns do not run on a host, so it has no home to read',
      });
    }
    const outcome = await this.homes.read(home.hostId, home.name, target);
    switch (outcome.kind) {
      case 'read':
        return computerFileViewOf(outcome.file);
      case 'no_file':
        throw new BotHomeFileNotFoundError({
          detail: 'path' in target ? `No file at ${target.path}` : `No log for job ${target.job}`,
        });
      case 'host_offline':
      case 'timed_out':
        throw hostUnavailable(outcome.kind);
      case 'not_supported':
        throw unreadable(outcome.kind);
      case 'failed':
        throw unreadable(outcome.kind, outcome.detail);
    }
  }

  private async home(scope: AccessScope, botId: BotId) {
    const bot = await this.lookup.bot(scope, botId);
    const name = botHomeName(bot.id);
    if (!botDocumentsOnHost(bot) || !bot.homeHostId) return { hostId: null, name };
    await this.hosts.assertUsable(scope, bot.homeHostId);
    return { hostId: bot.homeHostId, name };
  }
}

/** The host is its owner's to bring back, so this is not reported. */
function hostUnavailable(reason: 'host_offline' | 'timed_out'): AppError {
  return new BotHomeNotReadableError({
    detail: reason,
    extensions: { reason },
    reported: false,
  });
}

function unreadable(reason: 'not_supported' | 'failed', detail?: string): AppError {
  return new BotHomeNotReadableError({ detail: detail || reason, extensions: { reason } });
}
