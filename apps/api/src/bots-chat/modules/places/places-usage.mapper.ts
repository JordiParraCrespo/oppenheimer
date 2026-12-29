import { Injectable } from '@nestjs/common';
import type { PlacesUsage } from '@oppenheimer/shared';
import {
  PlacesSkuUsageResponseDto,
  PlacesUsageResponseDto,
} from './dtos/places-usage.response.dto';

/** A workspace's Places usage as `GET /places-usage` answers it. */
@Injectable()
export class PlacesUsageMapper {
  toResponse(usage: PlacesUsage): PlacesUsageResponseDto {
    const dto = new PlacesUsageResponseDto();
    dto.month = usage.month;
    dto.resetsAt = usage.resetsAt;
    dto.skus = usage.skus.map((row) => Object.assign(new PlacesSkuUsageResponseDto(), row));
    return dto;
  }
}
