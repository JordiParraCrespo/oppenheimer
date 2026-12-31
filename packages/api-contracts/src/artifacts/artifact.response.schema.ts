import { ARTIFACT_FORMATS } from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** An artifact as the list shows it: everything but its page. */
export const artifactSummaryResponseSchema = z
  .object({
    id: uuidSchema,
    botId: uuidSchema
      .nullable()
      .meta({ description: 'The bot that published it; null once that bot is deleted.' }),
    title: z.string(),
    format: z.enum(ARTIFACT_FORMATS),
    length: z.number().int().meta({ description: 'The page’s length, in characters.' }),
    shareSlug: z.string().nullable().meta({
      description:
        'The public link’s address: the page opens to anyone at `/a/<shareSlug>` on the console. Null while it is not shared.',
    }),
    sharedAt: instantSchema
      .nullable()
      .meta({ description: 'When its link was made public; null while it is not shared.' }),
    createdAt: instantSchema,
    updatedAt: instantSchema.meta({ description: 'Its last publish or revision.' }),
  })
  .meta({ id: 'ArtifactSummaryResponseDto' });

/** What a public link opens: the page and its title, nothing about its workspace or bot. */
export const sharedArtifactResponseSchema = z
  .object({
    title: z.string(),
    format: z.enum(ARTIFACT_FORMATS),
    content: z.string().meta({
      description:
        'The bot’s HTML or Markdown. Untrusted: run HTML only in a sandboxed frame on an origin of its own.',
    }),
    updatedAt: instantSchema.meta({ description: 'Its last publish or revision.' }),
    runsHtml: z.boolean().meta({
      description:
        'Whether the page’s workspace runs agents’ HTML (`visual_html`). False: show an HTML page as source, never run it, whoever reads the link.',
    }),
  })
  .meta({ id: 'SharedArtifactResponseDto' });

/** One artifact with its page. */
export const artifactResponseSchema = artifactSummaryResponseSchema
  .extend({
    content: z.string().meta({
      description:
        'The bot’s HTML or Markdown, as it wrote it. Untrusted: never render it as HTML on a page with any credential; the console runs HTML only in its sandboxed visuals frame.',
    }),
  })
  .meta({ id: 'ArtifactResponseDto' });
