import { Injectable } from '@nestjs/common';
import { CacheService, issueSingleUseTicket } from '@oppenheimer/backend-cache';
import { HostDesktopTicketUnavailableError } from '../host-errors.factory';
import { DESKTOP_SOCKET_PATH, type DesktopTicket, desktopTicketKey } from './desktop-ticket.port';

/** Single use, and long enough for a cold radio's DNS, TLS and upgrade (`AttachTicketFactory`). */
export const DESKTOP_TICKET_TTL_SECONDS = 60;

export interface IssuedDesktopTicket {
  ticket: string;
  url: string;
  expiresAt: Date;
}

/**
 * Mints a single-use ticket for a desktop its caller has already judged. It
 * is a terminal's attach ticket in every way that matters, because it buys
 * as much (`issueSingleUseTicket`): read-and-deleted by the relay, presented
 * as the WebSocket subprotocol and never in a URL.
 */
@Injectable()
export class DesktopTicketFactory {
  constructor(private readonly cache: CacheService) {}

  async issue(claim: DesktopTicket): Promise<IssuedDesktopTicket> {
    const issued = await issueSingleUseTicket(
      this.cache,
      desktopTicketKey,
      claim,
      DESKTOP_TICKET_TTL_SECONDS,
    );
    if (!issued) throw new HostDesktopTicketUnavailableError();
    return { ...issued, url: DESKTOP_SOCKET_PATH };
  }
}
