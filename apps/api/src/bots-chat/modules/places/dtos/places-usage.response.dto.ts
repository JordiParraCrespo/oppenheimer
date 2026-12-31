import {
  placesSkuUsageResponseSchema,
  placesUsageResponseSchema,
} from '@oppenheimer/api-contracts/bots-chat';
import { createZodDto } from 'nestjs-zod';

export class PlacesSkuUsageResponseDto extends createZodDto(placesSkuUsageResponseSchema) {}

export class PlacesUsageResponseDto extends createZodDto(placesUsageResponseSchema) {}
