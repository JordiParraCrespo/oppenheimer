import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import type { ListPage } from '../../config/list-page';
import { toListPageResponse } from '../../config/list-page.dto';
import { pairingTokenCursor } from '../application/host-list-cursor.policy';
import type { HostPairingTokenEntity } from '../domain/pairing/host-pairing-token.entity';
import type { PairingTokenPageResponseDto } from './pairing-token.response.dto';
import { PairingTokenResponseDto } from './pairing-token.response.dto';

@Injectable()
export class HostPairingTokenResponseMapper
  implements ResponseMapper<HostPairingTokenEntity, PairingTokenResponseDto>
{
  /** The digest never leaves the server; the display prefix is what identifies a row. */
  toResponse(entity: HostPairingTokenEntity): PairingTokenResponseDto {
    const dto = new PairingTokenResponseDto();
    dto.id = entity.id;
    dto.name = entity.intendedName;
    dto.prefix = entity.prefix;
    dto.createdFromIp = entity.createdFromIp;
    dto.redeemedFromIp = entity.redeemedFromIp;
    dto.expiresAt = entity.expiresAt.toISOString();
    dto.revokedAt = entity.revokedAt?.toISOString() ?? null;
    dto.redeemedAt = entity.redeemedAt?.toISOString() ?? null;
    dto.redeemedHostId = entity.redeemedHostId;
    dto.createdAt = entity.createdAt.toISOString();
    return dto;
  }

  toPageResponse(
    page: ListPage<HostPairingTokenEntity>,
    limit: number,
  ): PairingTokenPageResponseDto {
    return toListPageResponse(page, limit, pairingTokenCursor.encode, (row) =>
      this.toResponse(row),
    );
  }
}
