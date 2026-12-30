import type { IssuedAttachTicket } from '../application/terminal/attach-ticket-issuer.port';
import type { AttachTicketResponseDto } from './session.response.dto';

export class AttachTicketResponseMapper {
  static toResponse(issued: IssuedAttachTicket): AttachTicketResponseDto {
    return { ...issued, expiresAt: issued.expiresAt.toISOString() };
  }
}
