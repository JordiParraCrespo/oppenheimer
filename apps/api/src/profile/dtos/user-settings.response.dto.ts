import { userSettingsResponseSchema } from '@oppenheimer/api-contracts/profile';
import { createZodDto } from 'nestjs-zod';

/**
 * Returned with the defaults filled in when the user has never saved any, so a
 * client never has to decide what "unset" means.
 */
export class UserSettingsResponseDto extends createZodDto(userSettingsResponseSchema) {}
