/** What passes where there is no text of Wispr Flow to compare with. */
const PASS_WER = 0.1;
/** Two rates made of the same words may differ in the last digit. */
const ROUNDING = 1e-9;

/** The words a person would have to fix: lowercased, without punctuation or backticks. */
export function wordsOf(text) {
  return text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[`"“”«»¿?¡!.,;:()[\]{}]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/** Word error rate: the edits (substitutions, insertions, deletions) per word of `expected`. */
export function wer(expected, actual) {
  const want = wordsOf(expected);
  const got = wordsOf(actual);
  if (want.length === 0) return got.length === 0 ? 0 : 1;
  let previous = Array.from({ length: got.length + 1 }, (_, j) => j);
  for (let i = 1; i <= want.length; i++) {
    const row = [i];
    for (let j = 1; j <= got.length; j++) {
      const swap = previous[j - 1] + (want[i - 1] === got[j - 1] ? 0 : 1);
      row.push(Math.min(swap, previous[j] + 1, row[j - 1] + 1));
    }
    previous = row;
  }
  return previous[got.length] / want.length;
}

/**
 * The answer to a clip against what its speaker meant: the word error rate of the text, of the speech
 * model alone (`raw`) and of Wispr Flow, the rate it has to reach, and the names that came out wrong.
 */
export function score({ expected, names = [], wispr }, { text, raw }) {
  const wisprWer = wispr === undefined ? null : wer(expected, wispr);
  const bar = wisprWer ?? PASS_WER;
  const rate = wer(expected, text);
  return {
    wer: rate,
    rawWer: wer(expected, raw),
    wisprWer,
    bar,
    isGoodEnough: rate <= bar + ROUNDING,
    names,
    wrongNames: names.filter((name) => !text.includes(name)),
  };
}

export function percentile(values, p) {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

/** As a percentage, or a dash for the mean of nothing. */
export function meanPercent(values) {
  const known = values.filter((value) => value !== null);
  if (known.length === 0) return '—';
  const mean = known.reduce((sum, value) => sum + value, 0) / known.length;
  return `${(mean * 100).toFixed(1)} %`;
}
