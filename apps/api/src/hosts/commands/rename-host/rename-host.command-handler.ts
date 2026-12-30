import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { HostNotFoundError } from '../../application/host-errors.factory';
import { retryHostWrite } from '../../application/host-write-retry.policy';
import type { HostRepositoryPort } from '../../database/host.repository.port';
import { HOST_REPOSITORY } from '../../hosts.di-tokens';
import { RenameHostCommand } from './rename-host.command';

/**
 * Display only: no directory, branch or path on any machine is derived from a
 * host's name, so this is free and needs no coordination with the runner.
 *
 * A rename that loses to another write of the host (an unpair, the machine's
 * uninstall, another rename) is made again once on a fresh read, so the name
 * lands on the host as it now is and never puts back what the other write
 * changed. The clock is read on each try, so the timeline keeps the order the
 * renames landed in. Losing twice answers `HOSTS_009`.
 */
@CommandHandler(RenameHostCommand)
export class RenameHostCommandHandler implements ICommandHandler<RenameHostCommand, AggregateID> {
  constructor(
    @Inject(HOST_REPOSITORY)
    private readonly hosts: HostRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute(command: RenameHostCommand): Promise<AggregateID> {
    return retryHostWrite(command.hostId, async () => {
      const found = await this.hosts.findOneById(command.scope, command.hostId);
      if (found.isNone()) {
        throw new HostNotFoundError({ detail: `No host with id ${command.hostId}` });
      }
      const host = found.unwrap();
      host.rename(command.name, this.clock.now().toDate());
      await this.hosts.save(host);
      return host.id;
    });
  }
}
