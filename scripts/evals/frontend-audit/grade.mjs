import { pathOf } from '../support/review.mjs';
import { caseFiles } from './cases.mjs';

const SERIOUS = new Set(['high', 'medium']);

/** The rules that count as naming what is planted, and the files it may be named on. */
const rulesOf = ({ rule, accept = [] }) => [rule, ...accept];
const filesOf = ({ file, alsoFile = [] }) => [file, ...alsoFile];
const isMechanical = (rule) => rule.startsWith('M-');

/**
 * What the audit makes of the case: for each expected finding whether it is there, under its rule or
 * an accepted one; the `noise`, serious findings on the case's files that nobody expects and that
 * neither `tolerate` nor the case tolerates; and how many are `outside` the change.
 */
export function grade({ id, expect, tolerate: own = [] }, audit, tolerate) {
  const files = caseFiles(id);
  const findings = audit.findings.map((each) => ({ ...each, file: pathOf(each.file) }));
  const isFound = (expected) =>
    rulesOf(expected).some(
      (rule) =>
        (isMechanical(rule) && audit.checks?.[rule] === 'fail') ||
        findings.some(
          (found) =>
            found.rule === rule && (isMechanical(rule) || filesOf(expected).includes(found.file)),
        ),
    );
  const isExpected = ({ rule, file }) =>
    expect.some((each) => rulesOf(each).includes(rule) && filesOf(each).includes(file));
  return {
    expected: expect.map((each) => ({ ...each, isFound: isFound(each) })),
    noise: findings.filter(
      (found) =>
        files.includes(found.file) &&
        SERIOUS.has(found.severity) &&
        ![...tolerate, ...own].includes(found.rule) &&
        !isExpected(found),
    ),
    outside: findings.filter(({ file }) => !files.includes(file)).length,
  };
}
