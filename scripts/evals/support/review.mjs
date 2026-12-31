const FENCE = '```';

/**
 * What a reviewer ends its answer with: the last fenced `json` block that has `findings`, or the
 * whole answer. Null where there is none.
 */
export function reviewIn(answer) {
  if (!answer) return null;
  const candidates = [answer];
  const open = answer.lastIndexOf(`${FENCE}json`);
  if (open > -1) {
    const body = answer.slice(answer.indexOf('\n', open) + 1);
    // To the last fence before the first: a summary may quote a fence of its own.
    candidates.unshift(body.slice(0, body.lastIndexOf(FENCE)), body.slice(0, body.indexOf(FENCE)));
  }
  for (const candidate of candidates) {
    try {
      const review = JSON.parse(candidate.trim());
      if (Array.isArray(review?.findings)) return review;
    } catch {}
  }
  return null;
}

/** The path in the repository of a file as a reviewer writes it: from its worktree, or with a line. */
export const pathOf = (file) =>
  (file ?? '')
    .replace(/:\d+(:\d+)?$/, '')
    .replace(/^\.?\//, '')
    .replace(/^.*?(?=(apps|packages)\/)/, '');
