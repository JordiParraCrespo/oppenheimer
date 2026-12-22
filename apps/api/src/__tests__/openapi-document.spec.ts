import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { operationIdFor, withNullInEnums } from '../openapi-document';

/**
 * An operation's name is the generated client's function name, so it is
 * decided by one rule rather than by a decorator on each route.
 */
describe('operationIdFor', () => {
  it('names a slice by its use case, whatever its method is called', () => {
    expect(operationIdFor('FindHostsHttpController', 'list')).toBe('findHosts');
    expect(operationIdFor('MintPairingTokenHttpController', 'mint')).toBe('mintPairingToken');
  });

  it('names a route of a controller that holds several by its method', () => {
    expect(operationIdFor('OrganizationsController', 'listOrganizations')).toBe(
      'listOrganizations',
    );
  });
});

/**
 * What the console's client is generated from: a value the API answers and the
 * document leaves out is a value the client's types say cannot arrive.
 */
describe('a nullable enum', () => {
  const nullableEnums = (node: unknown, path = ''): [string, unknown[]][] => {
    if (typeof node !== 'object' || node === null) return [];
    const { nullable, enum: values } = node as { nullable?: unknown; enum?: unknown };
    const own: [string, unknown[]][] =
      nullable === true && Array.isArray(values) ? [[path, values]] : [];
    return [
      ...own,
      ...Object.entries(node).flatMap(([key, child]) => nullableEnums(child, `${path}/${key}`)),
    ];
  };

  it('gains null once, wherever it is, and a plain enum does not', () => {
    const document = {
      a: { type: 'string', enum: ['x'], nullable: true },
      b: [{ enum: ['x', null], nullable: true }],
      c: { enum: ['x'] },
    };

    expect(withNullInEnums(document)).toEqual({
      a: { type: 'string', enum: ['x', null], nullable: true },
      b: [{ enum: ['x', null], nullable: true }],
      c: { enum: ['x'] },
    });
  });

  it('lists null everywhere in the committed document, a pull request’s row included', () => {
    const document = JSON.parse(readFileSync(join(__dirname, '../../openapi.json'), 'utf8'));
    const found = nullableEnums(document);

    expect(found.map(([path]) => path)).toEqual(
      expect.arrayContaining([
        '/components/schemas/PullRequestRowDto/properties/checksRefusal',
        '/components/schemas/PullRequestRowDto/properties/blocker',
      ]),
    );
    expect(found.filter(([, values]) => !values.includes(null))).toEqual([]);
  });
});
