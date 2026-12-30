import type { IssuedDesktopTicket } from '../application/desktop/desktop-ticket.factory';
import type { DesktopTicketResponseDto } from './desktop-ticket.response.dto';

export class DesktopTicketResponseMapper {
  static toResponse(issued: IssuedDesktopTicket): DesktopTicketResponseDto {
    return { ...issued, expiresAt: issued.expiresAt.toISOString() };
  }
}
