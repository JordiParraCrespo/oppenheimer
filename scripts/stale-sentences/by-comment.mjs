/** For the signals that judge a whole comment, and not one sentence in it. */

/**
 * What `judgeOf(path)(block)` finds of each comment, `{ strength, why, about }`
 * or null, given to its sentences. Of all that is about the same thing the
 * sentence closest to the change counts in full and each next one less: whoever
 * opens a comment for one sentence reads the others.
 */
export function byComment(sentences, judgeOf) {
  const files = Map.groupBy(sentences, ({ path }) => path);
  return [...files].flatMap(([path, inFile]) => {
    const judge = judgeOf(path);
    const judged = [...Map.groupBy(inFile, ({ block }) => block)].flatMap(([block, inIt]) => {
      const found = judge(block);
      if (found === null) return [];
      const { strength, why, about = block } = found;
      return inIt.map((sentence) => ({
        sentence,
        strength: strength * (1 + sentence.closeness),
        why,
        about,
      }));
    });
    return [...Map.groupBy(judged, ({ about }) => about).values()].flatMap(fading);
  });
}

/** Whoever has gone through this many sentences about one thing has it open. */
const MOST_ABOUT_ONE = 4;

const fading = (found) =>
  found
    .toSorted((a, b) => b.strength - a.strength)
    .slice(0, MOST_ABOUT_ONE)
    .map((entry, place) => ({ ...entry, strength: entry.strength / (place + 1) }));
