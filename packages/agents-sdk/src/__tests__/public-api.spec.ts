/**
 * What the package exports, by name, for every entry of its `exports` map.
 * The package is versioned on its own, so a name added is a minor and a name
 * removed or turned from a value into a type breaks someone: both are a diff
 * of `api/exports.txt`, reviewed with the change (`vitest -u` writes it).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';

const ROOT = join(__dirname, '../..');

/** Each `exports` entry and the source its build is made from. */
function entries(): [string, string][] {
  const { exports } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  return Object.entries<{ default: string }>(exports)
    .filter(([entry]) => entry !== './package.json')
    .map(([entry, { default: file }]) => [
      entry,
      join(ROOT, file.replace('./dist/', 'src/').replace(/\.js$/, '.ts')),
    ]);
}

it('exports exactly the names in api/exports.txt', async () => {
  const program = ts.createProgram(
    entries().map(([, file]) => file),
    {
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      // Names and their kinds only: the standard library would be most of the work.
      noLib: true,
      types: [],
    },
  );
  const checker = program.getTypeChecker();
  const listed = entries().map(([entry, file]) => {
    const source = program.getSourceFile(file);
    const module = source && checker.getSymbolAtLocation(source);
    if (!module) throw new Error(`${entry} has no module at ${file}`);
    const names = checker.getExportsOfModule(module).map((symbol) => {
      const target =
        symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol;
      return `${target.flags & ts.SymbolFlags.Value ? 'value' : 'type '} ${symbol.name}`;
    });
    return `${entry}\n${names
      .sort()
      .map((name) => `  ${name}\n`)
      .join('')}`;
  });
  await expect(listed.join('\n')).toMatchFileSnapshot('../../api/exports.txt');
}, 30_000);
