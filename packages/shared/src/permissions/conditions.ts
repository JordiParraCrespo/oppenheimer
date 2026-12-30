/**
 * What a role's rule may say in its `conditions`.
 *
 * CASL evaluates conditions with a fixed list of operators and answers "no
 * match" to anything else, without an error: a `cannot` written with `$or`
 * denied nothing. These checks say what it can evaluate, so a role write
 * refuses the rest and {@link evaluableConditions} keeps a rule already stored
 * from failing open.
 */

/** Why one part of a rule's conditions cannot be evaluated, and where it is. */
export interface ConditionProblem {
  path: (string | number)[];
  message: string;
}

/** A whole string of the form `${path}`; its group is the path. */
export const PLACEHOLDER = /^\$\{([^}]+)\}$/;

/**
 * The placeholders a role may be saved with: the ones the API resolves in
 * every ability it builds. Another `user.*` field is on a request's principal
 * but not on the one a command or a bot is checked with, and the API gives an
 * ability no `scope`.
 */
export const ROLE_CONDITION_PLACEHOLDERS: readonly string[] = [
  'user.id',
  'user.role',
  'activeOrganizationId',
  'activeTeamId',
];

/** Far past any real rule; it bounds the recursion over a body someone sent. */
const MAX_DEPTH = 5;

/** `g` and `y` make a `RegExp` remember its last match, so the same row would match every other time. */
const REGEX_FLAGS = /^[imsu]*$/;

const ALTERNATIVES: Readonly<Record<string, string>> = {
  $or: 'write one rule per alternative',
  $and: 'put every condition in the same object',
  $nor: 'write one inverted rule per alternative',
  $not: 'use `$ne`, `$nin` or an inverted rule',
};

type Report = (path: ConditionProblem['path'], message: string) => void;

const isScalar = (value: unknown): boolean =>
  value === null ||
  value === undefined ||
  value instanceof Date ||
  ['string', 'number', 'boolean'].includes(typeof value);

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value) && !(value instanceof Date);

const isOrdered = (value: unknown): boolean =>
  value === undefined || value instanceof Date || ['string', 'number'].includes(typeof value);

const isScalarList = (value: unknown): boolean => Array.isArray(value) && value.every(isScalar);

interface Operator {
  accepts: (value: unknown) => boolean;
  needs: string;
}

const SINGLE: Operator = { accepts: isScalar, needs: 'a single value' };
const ORDERED: Operator = { accepts: isOrdered, needs: 'a string or a number' };
const LIST: Operator = { accepts: isScalarList, needs: 'a list of single values' };

/** Each operator the engine evaluates, with what it needs beside it. */
const OPERATORS: ReadonlyMap<string, Operator> = new Map<string, Operator>([
  ['$eq', SINGLE],
  ['$ne', SINGLE],
  ['$gt', ORDERED],
  ['$gte', ORDERED],
  ['$lt', ORDERED],
  ['$lte', ORDERED],
  ['$in', LIST],
  ['$nin', LIST],
  ['$all', LIST],
  ['$exists', { accepts: (value) => typeof value === 'boolean', needs: 'true or false' }],
  ['$size', { accepts: Number.isInteger, needs: 'a whole number' }],
  ['$regex', { accepts: (value) => typeof value === 'string', needs: 'a pattern' }],
  ['$options', { accepts: (value) => typeof value === 'string', needs: 'regex flags' }],
  ['$elemMatch', { accepts: isPlainObject, needs: 'conditions on the list’s items' }],
]);

/** Every part of `conditions` whose shape the engine cannot evaluate. */
function shapeProblems(conditions: Record<string, unknown>): ConditionProblem[] {
  const problems: ConditionProblem[] = [];
  checkFields(conditions, [], 0, (path, message) => problems.push({ path, message }));
  return problems;
}

function checkFields(
  conditions: Record<string, unknown>,
  path: ConditionProblem['path'],
  depth: number,
  report: Report,
): void {
  for (const [field, value] of Object.entries(conditions)) {
    const at = [...path, field];
    if (field.startsWith('$')) {
      report(at, unsupported(field));
    } else if (field in Object.prototype) {
      // The engine looks a field up among its operators without `hasOwn`, and throws on these.
      report(at, `\`${field}\` cannot be compared`);
    } else if (field.split('.').some((segment) => segment === '')) {
      report(at, 'A field needs a name');
    } else if (isPlainObject(value)) {
      checkOperators(value, at, depth, report);
    } else if (!isScalar(value)) {
      report(at, 'A field is compared with a single value; use `$in` for a list');
    }
  }
}

function checkOperators(
  operators: Record<string, unknown>,
  path: ConditionProblem['path'],
  depth: number,
  report: Report,
): void {
  const names = Object.keys(operators);
  if (names.length === 0 || !names.every((name) => name.startsWith('$'))) {
    report(path, 'An object holds operators only; name a nested field with a dotted path');
    return;
  }
  for (const [name, value] of Object.entries(operators)) {
    const at = [...path, name];
    const operator = OPERATORS.get(name);
    if (!operator) report(at, unsupported(name));
    else if (!operator.accepts(value)) report(at, `\`${name}\` needs ${operator.needs}`);
    else if (name === '$elemMatch') checkItems(value as Record<string, unknown>, at, depth, report);
  }
  checkRegex(operators, path, report);
}

function checkItems(
  conditions: Record<string, unknown>,
  path: ConditionProblem['path'],
  depth: number,
  report: Report,
): void {
  if (depth >= MAX_DEPTH) {
    report(path, `Conditions nest at most ${MAX_DEPTH} deep`);
  } else if (Object.keys(conditions).some((name) => OPERATORS.has(name))) {
    checkOperators(conditions, path, depth + 1, report);
  } else if (Object.keys(conditions).length === 0) {
    report(path, '`$elemMatch` needs conditions on the list’s items');
  } else {
    checkFields(conditions, path, depth + 1, report);
  }
}

function checkRegex(
  { $regex, $options }: Record<string, unknown>,
  path: ConditionProblem['path'],
  report: Report,
): void {
  if ($options !== undefined && $regex === undefined) {
    report([...path, '$options'], '`$options` needs a `$regex` beside it');
    return;
  }
  if (typeof $regex !== 'string') return;
  const flags = typeof $options === 'string' ? $options : '';
  if (!REGEX_FLAGS.test(flags)) {
    report([...path, '$options'], '`$options` takes the flags i, m, s and u');
    return;
  }
  try {
    new RegExp($regex, flags);
  } catch {
    report([...path, '$regex'], '`$regex` is not a valid pattern');
  }
}

function unsupported(name: string): string {
  const instead = ALTERNATIVES[name];
  return `\`${name}\` is not supported${instead ? `: ${instead}` : ''}`;
}

/** Every string in `value` that holds a placeholder, whole or not. */
function placeholdersIn(
  value: unknown,
  path: ConditionProblem['path'] = [],
): { path: ConditionProblem['path']; text: string }[] {
  if (typeof value === 'string') return value.includes('${') ? [{ path, text: value }] : [];
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, item]) =>
    placeholdersIn(item, [...path, Array.isArray(value) ? Number(key) : key]),
  );
}

/** Why a role cannot be saved with `conditions`: empty when it can. */
export function roleConditionProblems(conditions: Record<string, unknown>): ConditionProblem[] {
  const problems = shapeProblems(conditions);
  // Only over conditions of a known shape, whose depth is therefore bounded.
  if (problems.length > 0) return problems;
  return placeholdersIn(conditions).flatMap(({ path, text }) => {
    const name = text.match(PLACEHOLDER)?.[1];
    if (name !== undefined && ROLE_CONDITION_PLACEHOLDERS.includes(name)) return [];
    return [
      {
        path,
        message: `A placeholder is the whole value and one of ${ROLE_CONDITION_PLACEHOLDERS.join(', ')}`,
      },
    ];
  });
}

/**
 * Whether the engine can evaluate a stored rule's conditions, given what they
 * came to once their placeholders were resolved.
 *
 * `isResolved` answers for one placeholder path. `interpolated` is undefined
 * when they collapsed to no restriction, which is a rule without conditions.
 */
export function evaluableConditions(
  stored: Record<string, unknown>,
  interpolated: Record<string, unknown> | undefined,
  isResolved: (path: string) => boolean,
): boolean {
  if (interpolated !== undefined && shapeProblems(interpolated).length > 0) return false;
  return placeholdersIn(stored).every(({ text }) => {
    const name = text.match(PLACEHOLDER)?.[1];
    return name !== undefined && isResolved(name);
  });
}
