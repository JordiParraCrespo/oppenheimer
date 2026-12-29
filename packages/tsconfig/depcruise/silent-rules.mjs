/**
 * The rules that no violation shows to fire, path by path where a rule has
 * several. A pattern that stopped matching passes everything and says nothing,
 * so a test of a configuration holds that each of them refuses something.
 *
 * @param {{ name: string; to: { path?: string | string[] } }[]} rules
 * @param {{ rule: string; to: string }[]} violations
 */
export const silentRules = (rules, violations) =>
  rules.flatMap(({ name, to }) =>
    [to.path ?? '']
      .flat()
      .filter((path) => !violations.some((v) => v.rule === name && new RegExp(path).test(v.to)))
      .map((path) => `${name} ${path}`),
  );
