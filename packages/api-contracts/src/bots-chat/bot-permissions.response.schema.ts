import {
  BOT_PERMISSION_RULE_EFFECTS,
  BOT_PERMISSIONS,
  BOT_TOOL_DECISIONS,
  BOT_TOOL_GROUPS,
} from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** One tool, as Settings → Permissions lists it. */
export const botToolPermissionSchema = z
  .object({
    name: z.string().meta({ description: 'The tool, as the bot knows it (`merge_pull_request`).' }),
    group: z.enum(BOT_TOOL_GROUPS).meta({ description: 'The group it is listed under.' }),
    description: z.string().meta({ description: 'What it does, in a sentence.' }),
    asks: z
      .boolean()
      .meta({ description: 'It reaches outside Oppenheimer: asking is its default under Auto.' }),
    perCallOnly: z
      .boolean()
      .meta({ description: 'Every call is decided on its own: Allow is not offered for it.' }),
    decision: z
      .enum(BOT_TOOL_DECISIONS)
      .meta({ description: 'What it does now: the setting, or the default.' }),
    set: z
      .enum(BOT_TOOL_DECISIONS)
      .nullable()
      .meta({ description: 'The owner’s setting; null when the tool follows the preset.' }),
    reviewed: z.boolean().meta({
      description:
        'It asks, and Auto’s reviewer may let a call run without a card. False for a tool that always asks, and for one the owner set to Ask.',
    }),
  })
  .meta({ id: 'BotToolPermissionDto' });

/** One group of tools, as one choice. */
export const botToolGroupPermissionSchema = z
  .object({
    group: z.enum(BOT_TOOL_GROUPS).meta({ description: 'The group.' }),
    decision: z.enum(BOT_TOOL_DECISIONS).nullable().meta({
      description:
        'What its tools do together. `allow`: they run, though one decided call by call may still ask. `ask`: the ones that reach outside Oppenheimer ask, or every tool where none does but those decided call by call. `off`: all are off. Null while they stand apart.',
    }),
    set: z.enum(BOT_TOOL_DECISIONS).nullable().meta({
      description:
        'The same where it is the owner’s own choice; null while the tools it is about follow the preset.',
    }),
  })
  .meta({ id: 'BotToolGroupPermissionDto' });

/** A standing yes for every call of one tool on one thing. */
export const botToolGrantSchema = z
  .object({
    id: uuidSchema,
    tool: z.string(),
    subjectKind: z.string().meta({ description: 'What it covers: `repository`, `session`.' }),
    subjectLabel: z.string().meta({ description: 'How it is named: `acme/xrp-mobile`.' }),
    createdAt: instantSchema,
  })
  .meta({ id: 'BotToolGrantDto' });

/** A plain-language rule the reviewer reads before an asking call. */
export const botPermissionRuleSchema = z
  .object({
    id: uuidSchema,
    effect: z.enum(BOT_PERMISSION_RULE_EFFECTS),
    text: z.string(),
    createdAt: instantSchema,
  })
  .meta({ id: 'BotPermissionRuleDto' });

/** What a bot may do, group by group and tool by tool, and the rules over it. */
export const botPermissionsResponseSchema = z
  .object({
    preset: z
      .enum(BOT_PERMISSIONS)
      .meta({ description: 'The preset every tool with no setting follows.' }),
    groups: z
      .array(botToolGroupPermissionSchema)
      .meta({ description: 'Every group that has a tool, in the order they are listed.' }),
    tools: z.array(botToolPermissionSchema),
    grants: z.array(botToolGrantSchema).meta({ description: 'Newest first.' }),
    rules: z.array(botPermissionRuleSchema).meta({ description: 'Oldest first.' }),
  })
  .meta({ id: 'BotPermissionsResponseDto' });
