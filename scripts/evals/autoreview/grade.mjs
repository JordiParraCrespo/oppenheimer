import { pathOf } from '../support/review.mjs';
import { baseFiles, caseFiles } from './cases.mjs';

const SERIOUS = new Set(['P0', 'P1']);

/**
 * Whether the review is right about the case. It is of a planted one when a P0 or P1 finding sits on
 * one of its files and names the defect (`match`, over the summary), and of a decoy when no P0 or P1
 * finding sits on any of its files. With it, those findings, as the reason.
 */
export function grade({ id, decoyOf, expect }, { findings }) {
  const own = new Set([...caseFiles(id), ...baseFiles(id)]);
  const onCase = findings
    .filter(({ priority }) => SERIOUS.has(String(priority).toUpperCase()))
    .map(({ file, summary = '' }) => ({ file: pathOf(file), summary }))
    .filter(({ file }) => own.has(file));
  const names = new RegExp(expect?.match, 'i');
  const isRight = decoyOf
    ? onCase.length === 0
    : onCase.some(({ file, summary }) => expect.files.includes(file) && names.test(summary));
  return { isRight, why: onCase.map(({ file, summary }) => `${file}: ${summary}`).join('\n') };
}
