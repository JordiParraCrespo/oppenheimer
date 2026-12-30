import {
  BOT_AVATAR_COLORS,
  BOT_FACE_EYES,
  BOT_FACE_HATS,
  BOT_FACE_MOUTHS,
  BOT_PERMISSIONS,
  BOT_PROVIDERS,
  BOT_RUNTIMES,
  BOT_SECTIONS,
  BOT_URGENT_CHANNELS,
} from '@oppenheimer/shared';
import { SESSION_EFFORTS } from '@oppenheimer/shared/agents';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** The drawn face a bot had before it was a character: its hat, eyes and mouth. */
export const botFaceSchema = z
  .object({
    hat: z.enum(BOT_FACE_HATS),
    eyes: z.enum(BOT_FACE_EYES),
    mouth: z.enum(BOT_FACE_MOUTHS),
  })
  .meta({ id: 'BotFaceDto' });

export const botResponseSchema = z
  .object({
    id: uuidSchema,
    name: z.string().meta({ example: 'Feynman' }),
    description: z.string().meta({ example: 'Keeps the release notes honest.' }),
    avatarColor: z.enum(BOT_AVATAR_COLORS).meta({
      description:
        'Its avatar colour, which is the character it is: Meitner (mint), Oppie (tangerine), Albert (snow), Bohr (sky), Curie (lilac), Noether (lemon), Feynman (coral) or Wu (moss).',
    }),
    avatarFace: botFaceSchema.nullable().meta({
      description:
        'A drawn face picked before bots were characters; null when none was. The console no longer shows it.',
    }),
    groupId: uuidSchema.nullable().meta({ description: 'Its sidebar group; null is ungrouped.' }),
    position: z.number().meta({ description: 'Its order inside its group, from 0.' }),
    homeHostId: uuidSchema
      .nullable()
      .meta({ description: 'The host its turns run on; null until one is chosen.' }),
    provider: z
      .enum(BOT_PROVIDERS)
      .meta({ description: 'Who answers it, and so which engine runs.' }),
    model: z
      .string()
      .nullable()
      .meta({ description: "A model id the provider offers; null runs the provider's default." }),
    effort: z.enum(SESSION_EFFORTS).nullable().meta({
      description:
        'The effort level; null is Auto: turns run at medium on a model whose own default is lower, else at its own default.',
    }),
    permission: z
      .enum(BOT_PERMISSIONS)
      .meta({ description: 'How far a turn may go without asking.' }),
    createdByBotId: uuidSchema.nullable().meta({
      description:
        'The bot that created it (`create_bot`); null when it was made in the console, or once that bot is deleted.',
    }),
    learnAutomatically: z
      .boolean()
      .meta({ description: 'Whether what it decides to remember is saved without asking.' }),
    runtime: z.enum(BOT_RUNTIMES).meta({
      description:
        'Where its owner turns run: `oppenheimer`, in the API, or `host`, as Claude Code in its own folder on its home host.',
    }),
    urgentNoticesTo: z.enum(BOT_URGENT_CHANNELS).nullable().meta({
      description:
        'Where its urgent notices also go, in the owner’s own chat there (only where this bot answers them); null for the Inbox alone.',
    }),
    sections: z.array(z.enum(BOT_SECTIONS)).meta({
      description:
        'The console sections whose sidebar lists it beside Employees, in catalog order; empty shows it in Employees only.',
    }),
    createdAt: instantSchema,
    updatedAt: instantSchema,
    lastActivityAt: instantSchema.meta({
      description: 'Its last message, or when it last changed before it had one.',
    }),
    lastMessagePreview: z.string().nullable().meta({
      description: 'The start of its last message, for the sidebar; null before the first.',
    }),
    unread: z.boolean().meta({
      description:
        'Whether it replied since you last read its chat (`POST /bots/:id/acknowledge`); your own messages never make it unread.',
    }),
  })
  .meta({ id: 'BotResponseDto' });
