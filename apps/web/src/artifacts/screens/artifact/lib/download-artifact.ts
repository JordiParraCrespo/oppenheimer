/** A file name from the page's title: letters, digits and dashes, never empty. */
function fileName(title: string, format: 'html' | 'markdown'): string {
  const base =
    title
      .normalize('NFKD')
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'artifact';
  return `${base}.${format === 'html' ? 'html' : 'md'}`;
}

/**
 * Saves the page as the bot wrote it, `.html` or `.md`, through the browser's
 * download and never opened here: the file is the same untrusted page, and
 * what the reader does with it on their machine is theirs.
 */
export function downloadArtifact(artifact: {
  title: string;
  format: 'html' | 'markdown';
  content: string;
}): void {
  const type = artifact.format === 'html' ? 'text/html' : 'text/markdown';
  const href = URL.createObjectURL(new Blob([artifact.content], { type: `${type};charset=utf-8` }));
  const link = document.createElement('a');
  link.href = href;
  link.download = fileName(artifact.title, artifact.format);
  link.rel = 'noopener';
  link.click();
  URL.revokeObjectURL(href);
}
