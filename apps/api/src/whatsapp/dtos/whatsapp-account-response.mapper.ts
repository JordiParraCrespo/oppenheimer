import { Injectable } from '@nestjs/common';
import { whatsappNumberOf } from '../domain/whatsapp-owner-code.policy';
import type { WhatsappAccountView } from '../queries/find-whatsapp-accounts/find-whatsapp-accounts.query';
import { WhatsappAccountResponseDto } from './whatsapp-account.response.dto';

@Injectable()
export class WhatsappAccountResponseMapper {
  /**
   * The QR goes out only while pairing and still valid; `hostOnline` is the
   * link's, read now. The owner's numbers go out as `+digits`, never the
   * waiting code's hash.
   */
  toResponse({
    account: entity,
    hostOnline,
    readAt,
  }: WhatsappAccountView): WhatsappAccountResponseDto {
    const dto = new WhatsappAccountResponseDto();
    const showsQr = entity.showsQrAt(readAt);
    dto.id = entity.id;
    dto.hostId = entity.hostId;
    dto.label = entity.label;
    dto.status = entity.status;
    dto.hostOnline = hostOnline;
    dto.phone = entity.phone;
    dto.displayName = entity.displayName;
    dto.qr = showsQr ? entity.qr : null;
    dto.qrExpiresAt = showsQr ? (entity.qrExpiresAt?.toISOString() ?? null) : null;
    dto.statusReason = entity.statusReason;
    dto.disconnectedAt = entity.disconnectedAt?.toISOString() ?? null;
    dto.answeringBotId = entity.answeringBotId;
    dto.ownerNumber = whatsappNumberOf(entity.ownerPhone);
    dto.ownerPendingNumber = whatsappNumberOf(entity.ownerPendingPhone);
    dto.ownerCodeExpiresAt = entity.ownerCodeExpiresAt?.toISOString() ?? null;
    dto.ownerMovedAt = entity.isOwnerHeld ? (entity.ownerMovedAt?.toISOString() ?? null) : null;
    dto.linkedAt = entity.createdAt.toISOString();
    return dto;
  }
}
