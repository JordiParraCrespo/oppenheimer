/**
 * Every typed fake the API's specs build their code over (`*.spec-support.ts`
 * made with `fakeOf`), held to what makes a spec fail when the code reaches a
 * port the test did not plan for: a call no answer was given for throws and
 * names itself, every method of the port is on the fake, and no two tests
 * share one. Nothing in CI compiles the API's specs, so a fake's return type
 * alone would not catch a method added to a port: the methods are read from
 * the port's source instead.
 */
import { globSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { None } from 'oxide.ts';
import * as ts from 'typescript';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { turnCredentialsFake } from '../bots/__tests__/bots-ports.spec-support';
import { userRepositoryFake } from '../users/__tests__/users-ports.spec-support';
import { commandBusFake, dataSourceFake, queryBusFake } from './nest-fakes.spec-support';
import { fakeOf, unexpectedCallsTo } from './port-fake.spec-support';
import {
  entityManagerFake,
  ormRepositoryFake,
  queueFake,
  redisFake,
} from './store-fakes.spec-support';

const SRC = join(__dirname, '..');
const PACKAGES = join(SRC, '../../../packages/backend');

type Declaration = ts.InterfaceDeclaration | ts.ClassDeclaration | ts.TypeAliasDeclaration;

const parse = (file: string) =>
  ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);

/** The file a module specifier written in `from` names, or a package's source files. */
function sourcesOf(specifier: string, from: string): string[] {
  if (specifier.startsWith('.')) return [`${resolve(dirname(from), specifier)}.ts`];
  const owner = /^@oppenheimer\/backend-([\w-]+)/.exec(specifier)?.[1];
  if (!owner) return [];
  return globSync(`${PACKAGES}/${owner}/src/**/*.ts`).filter(
    (file) => !/__tests__|\.spec\./.test(file),
  );
}

function importOf(name: string, source: ts.SourceFile): string | undefined {
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const named = statement.importClause?.namedBindings;
    if (!named || !ts.isNamedImports(named)) continue;
    if (named.elements.some((element) => element.name.text === name)) {
      return statement.moduleSpecifier.getText().slice(1, -1);
    }
  }
  return undefined;
}

function declarationOf(name: string, source: ts.SourceFile): Declaration | undefined {
  const own = source.statements.find(
    (node): node is Declaration =>
      (ts.isInterfaceDeclaration(node) ||
        ts.isClassDeclaration(node) ||
        ts.isTypeAliasDeclaration(node)) &&
      node.name?.text === name,
  );
  if (own) return own;
  const specifier = importOf(name, source);
  if (!specifier) return undefined;
  for (const file of sourcesOf(specifier, source.fileName)) {
    if (!new RegExp(`\\b(interface|class|type) ${name}\\b`).test(readFileSync(file, 'utf8')))
      continue;
    const found = declarationOf(name, parse(file));
    if (found) return found;
  }
  return undefined;
}

const HIDDEN = ts.ModifierFlags.Private | ts.ModifierFlags.Protected | ts.ModifierFlags.Static;

/** The public methods a port or a class declares, with those it inherits. */
function methodsOf(declaration: Declaration): string[] {
  const inherits = (name: string) => {
    const base = declarationOf(name, declaration.getSourceFile());
    expect(base, `${name}, which ${declaration.name?.text} is made of`).toBeDefined();
    return base ? methodsOf(base) : [];
  };
  if (ts.isTypeAliasDeclaration(declaration)) {
    if (!ts.isTypeReferenceNode(declaration.type)) return [];
    return inherits(declaration.type.typeName.getText());
  }
  const own = [...declaration.members].flatMap((member) => {
    if (!ts.isMethodSignature(member) && !ts.isMethodDeclaration(member)) return [];
    return ts.getCombinedModifierFlags(member) & HIDDEN ? [] : [member.name.getText()];
  });
  const inherited = (declaration.heritageClauses ?? [])
    .filter((clause) => clause.token === ts.SyntaxKind.ExtendsKeyword)
    .flatMap((clause) => [...clause.types])
    .flatMap((base) => {
      if (base.expression.getText() !== 'Omit') return inherits(base.expression.getText());
      const [from, without] = base.typeArguments ?? [];
      if (!ts.isTypeReferenceNode(from)) throw new Error(`Cannot read ${base.getText()}`);
      const left = new Set(without.getText().match(/\w+/g));
      return inherits(from.typeName.getText()).filter((method) => !left.has(method));
    });
  return [...new Set([...own, ...inherited])].sort();
}

interface DeclaredFake {
  /** Where the fake is, for a failure to name. */
  file: string;
  maker: string;
  port: string;
  /** The methods the fake throws for when they are not answered. */
  listed: string[];
  declaration: Declaration | undefined;
}

/** Each function of a support file that makes a fake: `fakeOf<Port>('Port')` inside it. */
function fakesIn(file: string): DeclaredFake[] {
  const source = parse(file);
  return source.statements.filter(ts.isFunctionDeclaration).flatMap((maker) => {
    let port: string | undefined;
    const listed: string[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) {
        const [first] = node.arguments;
        if (node.expression.getText() === 'fakeOf') port = node.typeArguments?.[0].getText();
        if (/\.unexpected$/.test(node.expression.getText()) && first && ts.isStringLiteral(first)) {
          listed.push(first.text);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(maker);
    if (!port || !maker.name) return [];
    return [
      {
        file,
        maker: maker.name.text,
        port,
        listed: listed.sort(),
        declaration: declarationOf(port, source),
      },
    ];
  });
}

const fakes = globSync(`${SRC}/**/*.spec-support.ts`).flatMap(fakesIn);
/** The fakes of what this repository declares; Nest's and the stores' classes are not. */
const owned = fakes.filter((fake) => fake.declaration);

/**
 * What a fake answers without being told: a link's facts and its open socket.
 * Anything else that stops throwing by default is a change to say so here.
 */
const ANSWERED_BY_DEFAULT: Record<string, string[]> = { RunnerLink: ['send'] };

describe('the typed fakes', () => {
  // A support file imports the module it stands in for, some with a large graph
  // behind them: loading it is not what a test's own time limit is about.
  const modules = new Map<string, Record<string, unknown>>();
  beforeAll(async () => {
    for (const file of new Set(owned.map((fake) => fake.file))) {
      modules.set(file, await import(file));
    }
  }, 60_000);

  it('finds them, and the port each stands for', () => {
    expect(owned.length).toBeGreaterThan(100);
    expect(
      fakes
        .filter((fake) => !fake.declaration)
        .map((fake) => fake.maker)
        .sort(),
    ).toEqual([
      'commandBusFake',
      'dataSourceFake',
      'entityManagerFake',
      'ormRepositoryFake',
      'queryBusFake',
      'queueFake',
    ]);
  });

  it.each(owned.map((fake) => [fake.port, fake] as const))(
    '%s: carries every method',
    (_, fake) => {
      const { declaration, port, listed } = fake;
      if (!declaration) throw new Error(`${port} has no declaration`);
      const declared = methodsOf(declaration);
      expect(declared.length).toBeGreaterThan(0);
      expect([...listed, ...(ANSWERED_BY_DEFAULT[port] ?? [])].sort(), fake.file).toEqual(declared);
    },
  );

  it('has one fake per port', () => {
    const homes = owned.map(
      (fake) => `${fake.port} of ${fake.declaration?.getSourceFile().fileName}`,
    );
    expect(homes.filter((home, index) => homes.indexOf(home) !== index)).toEqual([]);
  });

  it.each(owned.map((fake) => [fake.maker, fake] as const))(
    '%s: throws on every call no answer was given for, and is fresh per call',
    (_, { file, maker, port, listed }) => {
      const make = modules.get(file)?.[maker];
      if (typeof make !== 'function') throw new Error(`${maker} is not exported`);
      const [first, second]: Record<string, unknown>[] = [make(), make()];

      expect(first).not.toBe(second);
      for (const method of listed) {
        const call = first[method];
        if (typeof call !== 'function') throw new Error(`${maker} has no ${method}`);
        expect(() => call()).toThrow(
          `${port}.${method} was called, and this test did not expect it`,
        );
      }
      expect(unexpectedCallsTo(first).sort()).toEqual(listed.map((method) => `${port}.${method}`));
      expect(unexpectedCallsTo(second)).toEqual([]);
    },
  );
});

describe('a fake a spec answers', () => {
  it('keeps the spec’s own spy, so it reads the calls from either', async () => {
    const worked = vi.fn(async () => undefined);
    const credentials = turnCredentialsFake({ worked });

    expect(credentials.worked).toBe(worked);
  });

  it('shares no answer and no call with another', async () => {
    const first = userRepositoryFake({ findOneByEmail: async () => None });
    const second = userRepositoryFake();
    first.findOneById.mockResolvedValue(None);

    await first.findOneByEmail('a@example.com');

    expect(first.findOneByEmail).toHaveBeenCalledWith('a@example.com');
    expect(second.findOneByEmail).not.toHaveBeenCalled();
    expect(() => second.findOneById('user-1')).toThrow('UserRepositoryPort.findOneById was called');
  });

  it('still shows a call the code under test swallowed', async () => {
    const users = userRepositoryFake();

    await (async () => users.findOneByEmail('a@example.com'))().catch(() => undefined);

    expect(unexpectedCallsTo(users)).toEqual(['UserRepositoryPort.findOneByEmail']);
  });

  it('names a method by the port it belongs to', () => {
    const fake = fakeOf<{ read(): string }>('ReaderPort');
    expect(fake.unexpected('read')).toThrow('ReaderPort.read was called');
  });
});

describe('the clients that hold no connection', () => {
  class Row {}

  it.each([
    ['CommandBus.execute', () => commandBusFake().execute({})],
    ['QueryBus.execute', () => queryBusFake().execute({})],
    ['DataSource.query', () => dataSourceFake().query('SELECT 1')],
    ['EntityManager.query', () => entityManagerFake({}).query('SELECT 1')],
    ['Repository.find', () => ormRepositoryFake(Row, {}).find()],
    ['Queue.add', () => queueFake({}).add('job', {})],
    ['Redis.get', () => redisFake().get('key')],
  ])('%s throws instead of reaching a server', (name, reach) => {
    expect(reach).toThrow(`${name} was called, and this test did not expect it`);
  });
});
