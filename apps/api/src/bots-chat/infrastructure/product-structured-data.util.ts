/** JSON-LD blocks read from one page, at most. */
const BLOCKS_MAX = 20;

/** A JSON-LD script's type, read inside one opening tag. */
const JSON_LD_TYPE = /\btype\s*=\s*["']?application\/ld\+json\b/;

/** The longest opening tag read: a longer one is not a script's. */
const TAG_MAX = 1_000;

/**
 * A page's JSON-LD blocks, as text. Every page `web_fetch` reads goes
 * through it, so it is one forward pass with `indexOf`, never a pattern
 * that backtracks over the page.
 */
export function structuredDataOf(html: string): string[] {
  // ASCII-only lower case keeps every index the same as in `html`.
  const lower = html.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
  const blocks: string[] = [];
  let from = 0;
  while (blocks.length < BLOCKS_MAX) {
    const open = lower.indexOf('<script', from);
    if (open === -1) break;
    const next = lower.charAt(open + 7);
    const tagEnd = lower.indexOf('>', open);
    if (tagEnd === -1) break;
    from = tagEnd + 1;
    if (!/[\s>/]/.test(next) || tagEnd - open > TAG_MAX) continue;
    const close = lower.indexOf('</script', tagEnd);
    if (close === -1) break;
    if (JSON_LD_TYPE.test(lower.slice(open, tagEnd))) {
      blocks.push(html.slice(tagEnd + 1, close).trim());
    }
    from = close + 8;
  }
  return blocks;
}
