import type { ArtifactFormat } from '@oppenheimer/shared/schemas/artifact';

/**
 * A page a bot published to the workspace's Artifacts, as the list shows it.
 * `botId` is null once the bot that published it is deleted.
 */
export interface ArtifactSummary {
  id: string;
  botId: string | null;
  title: string;
  format: ArtifactFormat;
  /** The page's length, in characters. */
  length: number;
  /** The public link's address, `/a/<shareSlug>`; null while it is not shared. */
  shareSlug: string | null;
  sharedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * One artifact with its page. `content` is the bot's own HTML or Markdown:
 * untrusted, drawn only by the visuals frame (HTML) or the console's Markdown
 * renderer, which drops raw HTML.
 */
export interface ArtifactEntity extends ArtifactSummary {
  content: string;
}

/**
 * What a public link opens, for anyone: the page and its title, nothing
 * about its workspace or the bot. Its content is as untrusted as any.
 */
export interface SharedArtifact {
  title: string;
  format: ArtifactSummary['format'];
  content: string;
  updatedAt: Date;
  /** Whether the page's own workspace runs agents' HTML; false, the reader sees its source. */
  runsHtml: boolean;
}
