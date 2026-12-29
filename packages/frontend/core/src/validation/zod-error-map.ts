import type { core } from 'zod';

/**
 * Keys {@link createZodErrorMap} resolves. The apps' `t()` is typed over the English
 * catalog, so a key missing there does not compile. One missing from another
 * language does, and fails `pnpm check:practices`.
 */
const VALIDATION_MESSAGE_KEYS = [
  'validation.required',
  'validation.invalid',
  'validation.email',
  'validation.url',
  'validation.format',
  'validation.choice',
  'validation.date',
  'validation.minLength',
  'validation.maxLength',
  'validation.minItems',
  'validation.maxItems',
  'validation.min',
  'validation.max',
  'validation.multipleOf',
  'validation.tooLong',
  'validation.endBeforeStart',
] as const;

export type ValidationMessageKey = (typeof VALIDATION_MESSAGE_KEYS)[number];

/**
 * Message lookup with interpolation params. Narrower than i18next's `t` on
 * purpose: a `t` typed over the full catalog is assignable to this, so the apps
 * pass theirs straight in and still catch a missing key at compile time.
 */
export type TranslateFn = (key: ValidationMessageKey, params?: Record<string, unknown>) => string;

function isValidationMessageKey(value: unknown): value is ValidationMessageKey {
  return (VALIDATION_MESSAGE_KEYS as readonly unknown[]).includes(value);
}

/** The value an issue inside `input` is about: Zod keeps its path, not the value. */
function valueAt(input: unknown, path: readonly PropertyKey[]): unknown {
  return path.reduce<unknown>(
    (value, key) => (value as Record<PropertyKey, unknown> | null | undefined)?.[key],
    input,
  );
}

/**
 * Whether an issue says "this was the wrong branch", not "this branch's value
 * is wrong". A union reports one set of issues per branch; these are the
 * branches that never applied: another type, or a literal it is not. A choice
 * of several values did apply once the value is a string at all.
 */
function isWrongBranch(issue: core.$ZodIssue, unionInput: unknown): boolean {
  if (issue.code === 'invalid_type') return true;
  if (issue.code !== 'invalid_value') return false;
  return issue.values.length === 1 || typeof valueAt(unionInput, issue.path) !== 'string';
}

/**
 * The first issue of a union that is about a value, not about its type. A list
 * sent where text goes is reported twice at one path, once for its type and
 * once for its length, and the length of a value of the wrong type says nothing.
 */
function branchIssue(
  branches: readonly (readonly core.$ZodIssue[])[],
  unionInput: unknown,
): core.$ZodIssue | undefined {
  for (const branch of branches) {
    const mistyped = new Set<string>();
    for (const issue of branch) {
      const at = JSON.stringify(issue.path);
      if (isWrongBranch(issue, unionInput)) mistyped.add(at);
      else if (!mistyped.has(at)) return issue;
    }
  }
  return undefined;
}

/** Zod reports a literal and an enum under one code; only an enum is a choice. */
function isLiteral(issue: core.$ZodRawIssue): boolean {
  return issue.inst?._zod.def !== undefined && 'type' in issue.inst._zod.def
    ? issue.inst._zod.def.type === 'literal'
    : false;
}

function isMissing(input: unknown): boolean {
  return input === undefined || input === null;
}

/**
 * The schemas in `@oppenheimer/shared` are shared with the API, so they state
 * constraints, not messages. Forms need those constraints worded in the user's
 * language, so every issue code is mapped onto a `validation.*` key at parse
 * time — none falls through to Zod's own English. A check that states its own
 * message still wins (Zod never asks the map), which is why the shared schemas
 * do not.
 *
 * A `refine` has no issue code of its own worth reading (`custom`), so it names
 * its message through its params: `.refine(fn, { params: { i18nKey:
 * 'validation.tooLong' } })`. Other params are interpolated. A `refine` that
 * names none reads as the generic `validation.invalid`.
 */
export function createZodErrorMap(t: TranslateFn): core.$ZodErrorMap {
  return (issue) => {
    switch (issue.code) {
      case 'invalid_type':
        if (isMissing(issue.input)) return t('validation.required');
        // A `Date` that is no date, as opposed to something that is not one.
        if (issue.expected === 'date' && issue.input instanceof Date) return t('validation.date');
        return t('validation.invalid');

      case 'invalid_format':
        if (issue.format === 'email') return t('validation.email');
        if (issue.format === 'url') return t('validation.url');
        // A regex, a uuid, a datetime, a prefix: the value has the wrong shape.
        return t('validation.format');

      case 'invalid_union': {
        // The discriminator named none of the options.
        if (issue.discriminator !== undefined) return t('validation.choice');
        // An optional field is often `schema.or(z.literal(''))`, so an empty
        // control can mean "none"; a failure then reports at the union, which
        // says nothing. The branch that applied is the one whose issues are
        // about the value rather than about its type — surface its first
        // issue, already worded by this map when Zod raised it.
        return branchIssue(issue.errors, issue.input)?.message ?? t('validation.invalid');
      }

      case 'invalid_value':
        if (isLiteral(issue)) return t('validation.invalid');
        if (isMissing(issue.input)) return t('validation.required');
        return typeof issue.input === 'string' ? t('validation.choice') : t('validation.invalid');

      case 'too_small': {
        const min = Number(issue.minimum);
        switch (issue.origin) {
          case 'string':
            return min <= 1 ? t('validation.required') : t('validation.minLength', { min });
          case 'array':
          case 'set':
            return t('validation.minItems', { min });
          case 'number':
          case 'int':
          case 'bigint':
            return t('validation.min', { min });
          default:
            return t('validation.invalid');
        }
      }

      case 'too_big': {
        const max = Number(issue.maximum);
        switch (issue.origin) {
          case 'string':
            return t('validation.maxLength', { max });
          case 'array':
          case 'set':
            return t('validation.maxItems', { max });
          case 'number':
          case 'int':
          case 'bigint':
            return t('validation.max', { max });
          default:
            return t('validation.invalid');
        }
      }

      case 'not_multiple_of':
        return t('validation.multipleOf', { step: Number(issue.divisor) });

      case 'custom': {
        const { i18nKey, ...params } = issue.params ?? {};
        return isValidationMessageKey(i18nKey)
          ? t(i18nKey, Object.keys(params).length ? params : undefined)
          : t('validation.invalid');
      }

      // A key a record refuses is worded as what is wrong with the key.
      case 'invalid_key':
        return issue.issues[0]?.message ?? t('validation.invalid');

      // unrecognized_keys, invalid_element: nothing more specific
      // to say to a person filling in a form.
      default:
        return t('validation.invalid');
    }
  };
}
