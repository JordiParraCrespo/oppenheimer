import { SESSION_HOST_READ_STATES } from '@oppenheimer/shared';
import { SESSION_CHANGE_STATUSES, SESSION_CHANGES_SCOPES } from '@oppenheimer/shared/protocol';
import { uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

export const sessionChangedFileSchema = z
  .object({
    path: z.string().meta({ description: 'Relative to the checkout’s root, `/`-separated.' }),
    oldPath: z.string().nullable().meta({
      description: 'Where a renamed or copied file came from; null for any other change.',
    }),
    status: z
      .enum(SESSION_CHANGE_STATUSES)
      .meta({ description: '`untracked` is new and never added to git.' }),
    additions: z.number().meta({ description: 'Lines added; 0 for a binary file.' }),
    deletions: z.number().meta({ description: 'Lines removed; 0 for a binary file.' }),
    binary: z.boolean(),
    patch: z.string().nullable().meta({
      description:
        'The file’s unified diff from its `diff --git` line; null when binary or left out.',
    }),
    patchOmitted: z
      .boolean()
      .meta({ description: 'The patch was left out: too long for one read, or not read in time.' }),
  })
  .meta({ id: 'SessionChangedFileDto' });

export const sessionCheckoutChangesSchema = z
  .object({
    repository: z.string().meta({ description: '`owner/name`.' }),
    checkoutId: uuidSchema.nullable().meta({
      description:
        'The checkout these changes are in; null for a session started from the host’s own CLI.',
    }),
    baseBranch: z.string().nullable().meta({
      description: 'What the session’s branch was cut from; null when the host did not say.',
    }),
    base: z
      .string()
      .nullable()
      .meta({ description: 'The commit compared with; null when the branch has no commit yet.' }),
    approximate: z.boolean().meta({
      description:
        'The branch’s history did not reach its base yet (the host is still fetching it), so the base branch’s tip stood in: what the base gained since shows reversed.',
    }),
    files: z.array(sessionChangedFileSchema),
    omittedFiles: z
      .number()
      .meta({ description: 'Files past the bound of one read, counted and left out.' }),
    additions: z.number().meta({ description: 'Lines added across `files`.' }),
    deletions: z.number().meta({ description: 'Lines removed across `files`.' }),
  })
  .meta({ id: 'SessionCheckoutChangesDto' });

export const sessionChangesResponseSchema = z
  .object({
    state: z.enum(SESSION_HOST_READ_STATES).meta({
      description:
        '`listed`: `checkouts` is what the host read now. `host_offline`: the host has no link. `not_supported`: its runner cannot read changes, or the session is not on it.',
    }),
    scope: z.enum(SESSION_CHANGES_SCOPES),
    checkouts: z.array(sessionCheckoutChangesSchema).meta({
      description: 'One entry per checkout, the first checkout first; none for a folder session.',
    }),
  })
  .meta({ id: 'SessionChangesResponseDto' });
