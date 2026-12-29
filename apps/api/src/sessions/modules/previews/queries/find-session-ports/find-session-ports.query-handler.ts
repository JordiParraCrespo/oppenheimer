import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import type { HostAccessPort } from '../../../../../hosts/application/access/host-access.port';
import { HOST_ACCESS } from '../../../../../hosts/hosts.di-tokens';
import type { SessionLoaderPort } from '../../../../application/session-loader.port';
import { SESSION_LOADER } from '../../../../sessions.di-tokens';
import { SessionFoldersTimedOutError } from '../../application/previews-errors.factory';
import type { SessionPort, SessionPortsPort } from '../../application/session-ports.port';
import type { SessionPortsState } from '../../domain/session-ports.types';
import { SESSION_PORTS } from '../../previews.di-tokens';
import { FindSessionPortsQuery } from './find-session-ports.query';

export interface SessionPortsRead {
  state: SessionPortsState;
  ports: SessionPort[];
}

/**
 * The Browser tab's read: the
 * ports the session listens on, asked of its runner live, so a dev server
 * that just started appears on the tab's next poll. A host with no link, or a
 * runner that cannot list, is an answer the tab draws rather than a failure;
 * a runner that does not answer in time is `SESSIONS_031`.
 */
@QueryHandler(FindSessionPortsQuery)
export class FindSessionPortsQueryHandler
  implements IQueryHandler<FindSessionPortsQuery, SessionPortsRead>
{
  constructor(
    @Inject(SESSION_LOADER)
    private readonly loader: SessionLoaderPort,
    @Inject(HOST_ACCESS)
    private readonly hosts: HostAccessPort,
    @Inject(SESSION_PORTS)
    private readonly ports: SessionPortsPort,
  ) {}

  async execute(query: FindSessionPortsQuery): Promise<SessionPortsRead> {
    const session = await this.loader.requireLiveOnHost(query.scope, query.sessionId);
    await this.hosts.assertUsable(query.scope, session.hostId);
    const outcome = await this.ports.list(session.hostId, session.id);
    switch (outcome.kind) {
      case 'listed':
        return { state: 'listed', ports: outcome.ports };
      case 'host_offline':
      case 'not_supported':
        return { state: outcome.kind, ports: [] };
      case 'failed':
        // `PORT_003`: the runner cannot read sockets on its platform.
        return { state: 'not_supported', ports: [] };
      case 'timed_out':
        throw new SessionFoldersTimedOutError({
          detail: 'The host did not list the session’s ports in time',
        });
    }
  }
}
