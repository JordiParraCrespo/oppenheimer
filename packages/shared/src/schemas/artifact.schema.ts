import { z } from 'zod';

/**
 * An artifact: a page a bot built and kept in the workspace, read in the
 * console's Artifacts. Its content is the bot's own HTML or Markdown; the
 * console never runs that HTML on its own origin (the visuals origin, in a
 * sandboxed frame, network closed), and draws Markdown with its own renderer,
 * which drops raw HTML.
 */
export const ARTIFACT_FORMATS = ['html', 'markdown'] as const;
export const artifactFormatSchema = z.enum(ARTIFACT_FORMATS);
export type ArtifactFormat = z.infer<typeof artifactFormatSchema>;

export const ARTIFACT_TITLE_MAX = 120;

/** The most characters one artifact holds: a long report, not a site with its assets inlined. */
export const ARTIFACT_CONTENT_MAX = 500_000;

/** The most artifacts a workspace keeps; the list reads them all, without content. */
export const ARTIFACTS_PER_WORKSPACE_MAX = 200;

/** The most artifacts one bot turn publishes or revises. */
export const ARTIFACTS_PER_TURN = 3;

/** A public link's address: 16 random bytes in base64url, `/a/<slug>`. */
export const ARTIFACT_SHARE_SLUG_PATTERN = /^[A-Za-z0-9_-]{22}$/;

/** `POST /shared-artifacts/lookup`: the address travels in the body, never in a path an access log keeps. */
export const findSharedArtifactSchema = z.object({
  slug: z.string().regex(ARTIFACT_SHARE_SLUG_PATTERN),
});
export type FindSharedArtifactDto = z.infer<typeof findSharedArtifactSchema>;
