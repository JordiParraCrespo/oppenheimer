import {
  botPermissionRuleSchema,
  botPermissionsResponseSchema,
  botToolGrantSchema,
  botToolGroupPermissionSchema,
  botToolPermissionSchema,
} from '@oppenheimer/api-contracts/bots-chat';
import { createZodDto } from 'nestjs-zod';

/** One tool, as Settings → Permissions lists it. */
export class BotToolPermissionDto extends createZodDto(botToolPermissionSchema) {}

/** One group of tools, as one choice. */
export class BotToolGroupPermissionDto extends createZodDto(botToolGroupPermissionSchema) {}

/** A standing yes for every call of one tool on one thing. */
export class BotToolGrantDto extends createZodDto(botToolGrantSchema) {}

/** A plain-language rule the reviewer reads before an asking call. */
export class BotPermissionRuleDto extends createZodDto(botPermissionRuleSchema) {}

/** What a bot may do, tool by tool, and the rules over it. */
export class BotPermissionsResponseDto extends createZodDto(botPermissionsResponseSchema) {}
