import ts from 'typescript';

/**
 * How the API's code raises an error, read from its syntax: the one place that
 * knows, for the specs that ask what a file raises (`named-errors.spec.ts`,
 * `route-documentation.spec.ts`). A new helper that raises for its caller goes here.
 */

/** Where a helper that raises for its caller takes the class, by argument position. */
const RAISES_FOR_ITS_CALLER: Record<string, number> = {
  requireFound: 1,
  UpstreamLimiter: 1,
  upstreamRateLimited: 0,
  appErrorOf: 0,
};

/** The options of the shared upload interceptor that take one. */
const UPLOAD_REFUSALS = new Set(['tooLarge', 'missing']);

/**
 * What a plain raise names: `XErrors.KEY`, or the expression that chose it. A helper
 * handed a class, or anything but a catalog entry, is not one.
 */
function plainlyRaised(node: ts.Node): string[] {
  if (ts.isPropertyAssignment(node) && UPLOAD_REFUSALS.has(node.name.getText())) {
    return entriesIn(node.initializer);
  }
  if (ts.isShorthandPropertyAssignment(node) && UPLOAD_REFUSALS.has(node.name.text)) {
    return entriesIn(node.name);
  }
  if (!ts.isNewExpression(node) && !ts.isCallExpression(node)) return [];
  const raiser = node.expression.getText();
  const given = node.arguments ?? [];
  if (raiser === 'AppError') return given.slice(0, 1).map((entry) => entry.getText());
  const position = RAISES_FOR_ITS_CALLER[raiser];
  return position === undefined ? [] : entriesIn(given[position]);
}

/**
 * The entries of an expression: by their catalog, by the bare key taken out of it, or held in a
 * constant. A condition has those of both its answers.
 */
function entriesIn(node: ts.Expression | undefined): string[] {
  if (node && ts.isConditionalExpression(node)) {
    return [node.whenTrue, node.whenFalse].flatMap(entriesIn);
  }
  const named = node?.getText().match(/\b\w+Errors\.\w+|^[A-Z][A-Z\d_]+$/g) ?? [];
  if (named.length > 0 || !node || !ts.isIdentifier(node)) return named;
  return entriesIn(constantNamed(node.text, node.getSourceFile()));
}

/** What the constant of a file with this name was given. */
function constantNamed(name: string, within: ts.Node): ts.Expression | undefined {
  if (ts.isVariableDeclaration(within) && within.name.getText() === name) return within.initializer;
  return ts.forEachChild(within, (child) => constantNamed(name, child));
}

/** The tenant guards, which raise the authz kernel's entry and name no class. */
const TENANT_GUARDS = new Set(['requireTenant', 'requireOrganization']);

/** A file that has none of these raises no plain entry, and need not be parsed. */
const RAISERS = ['AppError', ...Object.keys(RAISES_FOR_ITS_CALLER), ...UPLOAD_REFUSALS];
export const mayRaisePlainly = (text: string) => RAISERS.some((name) => text.includes(name));

function walkSource(text: string, visit: (node: ts.Node) => void): void {
  const each = (node: ts.Node): void => {
    visit(node);
    ts.forEachChild(node, each);
  };
  each(ts.createSourceFile('source.ts', text, ts.ScriptTarget.Latest, true));
}

/** The entries that a file raises as a plain `AppError`, in order. */
export function plainRaisesIn(text: string): string[] {
  const raised: string[] = [];
  walkSource(text, (node) => raised.push(...plainlyRaised(node)));
  return raised;
}

/**
 * What a file raises itself, as the names it uses: `XErrors.KEY`, and every
 * `XError` class it mentions past its imports, since a class is raised by
 * handing it to any helper. Comparing with an entry's code raises nothing.
 */
export function raisedNames(text: string): string[] {
  const names = new Set<string>();
  walkSource(text, (node) => {
    for (const plain of plainlyRaised(node)) names.add(plain);
    if (ts.isCallExpression(node) && TENANT_GUARDS.has(node.expression.getText())) {
      names.add('TenancyErrors.NO_ACTIVE_ORGANIZATION');
    }
    if (ts.isIdentifier(node) && /^[A-Z]\w*Error$/.test(node.text)) {
      if (!ts.isImportSpecifier(node.parent)) names.add(node.text);
    }
  });
  return [...names];
}
