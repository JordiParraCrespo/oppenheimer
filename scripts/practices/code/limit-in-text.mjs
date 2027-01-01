/** A limit typed into a sentence, an error's or a description's, instead of the constant that holds it. */
import ts from 'typescript';
import { isProduction } from '../support/paths.mjs';

const BOUND =
  '(?:at most|at least|(?<!add )up to|no more than|no fewer than|no longer than|more than|fewer than|less than|longer than|under|over|below|above|within|max|maximum of|minimum of)';
const UNIT = '(?:second|minute|hour|day|week|month)s?';
const IN_DIGITS = new RegExp(`\\b${BOUND} (?:about )?\\$?(?<number>\\d+(?:[_,.]\\d+)*)`, 'gi');
const IN_WORDS = new RegExp(
  `\\b${BOUND} (?:half an?|two|three|five|ten|fifteen|twenty|thirty|sixty) ${UNIT}\\b`,
  'i',
);
const IN_ONE = new RegExp(`\\b${BOUND} (?:about )?an? ${UNIT}\\b`, 'i');
/** `at least 1`, `up to 2`: a word for some or for both, not a limit somebody will move. */
const SMALLEST_LIMIT = 3;

const isText = (node) =>
  ts.isStringLiteralLike(node) ||
  ts.isTemplateHead(node) ||
  ts.isTemplateMiddleOrTemplateTail(node) ||
  ts.isJsxText(node);

/** A description may say `usually within a minute`; what a failure says will happen is a promise. */
function limitIn(text, isFailure) {
  const inDigits = [...text.matchAll(IN_DIGITS)].find(
    ({ groups }) => Number(groups.number.replace(/[_,]/g, '')) >= SMALLEST_LIMIT,
  );
  return inDigits ?? text.match(IN_WORDS) ?? (isFailure ? text.match(IN_ONE) : null);
}

export default {
  rule: '.agents/rules/readable-code.md#Values',
  fix: 'Make the sentence a template with the constant in it, as `find-bots.http.controller.ts` does with `PAGINATION.MAX_LIMIT`. When no constant holds the number yet, name it first.',
  excusable: true,
  /** A prompt tells a model how much to write: a limit no code holds. */
  reads: (path) =>
    isProduction(path) && /^(apps|packages)\//.test(path) && !path.includes('/prompts/'),
  file(file) {
    (function walk(node) {
      const limit = isText(node)
        ? limitIn(node.text, ts.findAncestor(node, ts.isThrowStatement) !== undefined)
        : null;
      if (limit) file.hit(node, `a limit typed into a sentence: "${limit[0]}"`);
      ts.forEachChild(node, walk);
    })(file.source);
  },
};
