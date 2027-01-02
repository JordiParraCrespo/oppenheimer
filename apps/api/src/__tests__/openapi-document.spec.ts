import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { OpenAPIObject } from '@nestjs/swagger';
import type { SchemaObject } from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';
import { GUARD_FORBIDDEN } from '@oppenheimer/backend-core';
import { describe, expect, it } from 'vitest';
import {
  asDocumentedTypes,
  operationIdFor,
  withDescribedRefs,
  withGuardRefusals,
  withNullInEnums,
  withoutJsonSchema2020,
} from '../openapi-document';

/** A document of these paths and nothing else. */
const documentOf = (paths: OpenAPIObject['paths']): OpenAPIObject => ({
  openapi: '3.0.0',
  info: { title: 'A document', version: '1' },
  paths,
});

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

/** Readers of a 3.0 document refuse a number where the exclusive flag goes. */
describe('withoutJsonSchema2020', () => {
  it('writes an exclusive bound the 3.0 way, however deep it sits', () => {
    expect(
      withoutJsonSchema2020({ items: { exclusiveMinimum: 0, maximum: 5 }, minItems: 1 }),
    ).toEqual({ items: { minimum: 0, exclusiveMinimum: true, maximum: 5 }, minItems: 1 });
  });

  it('drops the contentEncoding keyword and keeps a property of that name', () => {
    expect(withoutJsonSchema2020({ format: 'base64', contentEncoding: 'base64' })).toEqual({
      format: 'base64',
    });
    const properties = { contentEncoding: { type: 'string' } };
    expect(withoutJsonSchema2020(properties)).toEqual(properties);
  });

  it('drops the propertyNames of a record and keeps a property of that name', () => {
    expect(
      withoutJsonSchema2020({ propertyNames: { type: 'string' }, additionalProperties: {} }),
    ).toEqual({ additionalProperties: {} });
    const properties = { propertyNames: { type: 'array' } };
    expect(withoutJsonSchema2020(properties)).toEqual(properties);
  });
});

/** The client's comments come from these descriptions, and a 3.0 reader drops what is beside a `$ref`. */
describe('withDescribedRefs', () => {
  const $ref = '#/components/schemas/HostStatus';

  it('keeps the description of a field that is another schema', () => {
    expect(withDescribedRefs({ status: { $ref, description: 'One word.' } })).toEqual({
      status: { description: 'One word.', allOf: [{ $ref }] },
    });
  });

  it('leaves a bare reference as it is', () => {
    expect(withDescribedRefs({ items: { $ref } })).toEqual({ items: { $ref } });
  });
});

/**
 * The console sends `?acceptUnpushedWork=true` from a boolean, so the client's
 * type stays the one the route documents, not the schema's two literals.
 */
describe('asDocumentedTypes', () => {
  const documented = (schema: SchemaObject) => {
    asDocumentedTypes(
      documentOf({
        '/x': { get: { parameters: [{ name: 'q', in: 'query', schema }], responses: {} } },
      }),
    );
    return schema;
  };

  it('drops the literals under a documented boolean', () => {
    expect(documented({ type: 'boolean', enum: ['true', 'false'] })).toEqual({ type: 'boolean' });
  });

  it('drops the list keywords under a documented string, and keeps them on a list', () => {
    expect(documented({ type: 'string', items: {}, minItems: 1, maxItems: 9 })).toEqual({
      type: 'string',
    });
    const list = { type: 'array', items: { type: 'string', enum: ['a'] }, minItems: 1 };
    expect(documented({ ...list })).toEqual(list);
  });
});

/** A route's own 403 replaces its controller's in Swagger, which lost the guards' codes. */
describe('withGuardRefusals', () => {
  const described = (responses: Record<string, string>) => {
    const document = documentOf({
      '/w': {
        get: {
          responses: Object.fromEntries(
            Object.entries(responses).map(([status, description]) => [status, { description }]),
          ),
        },
      },
    });
    const { get } = withGuardRefusals(document).paths['/w'];
    return (get?.responses[403] as { description: string } | undefined)?.description;
  };

  it('puts the guards’ refusal beside a 403 of the route’s own, once', () => {
    const both = described({ 401: 'AUTH_001 — No credential', 403: 'WIDGET_004 — Not yours' });

    expect(both).toBe(`WIDGET_004 — Not yours\n\n${GUARD_FORBIDDEN}`);
    expect(described({ 401: 'AUTH_001 — No credential', 403: both ?? '' })).toBe(both);
  });

  it('leaves a route with no guard as it is', () => {
    expect(described({ 401: 'WIDGET_009 — Sign in to open it', 403: 'Not shared' })).toBe(
      'Not shared',
    );
    expect(described({ 200: 'Fine' })).toBeUndefined();
  });

  it('holds for every guarded route of the committed document', () => {
    const { paths } = JSON.parse(readFileSync(join(__dirname, '../../openapi.json'), 'utf8')) as {
      paths: Record<string, Record<string, { operationId: string; responses: Described }>>;
    };
    const without = Object.values(paths)
      .flatMap((methods) => Object.values(methods))
      .filter(({ responses }) => responses[401]?.description.includes('AUTH_001'))
      .filter(({ responses }) => !responses[403]?.description.includes(GUARD_FORBIDDEN));

    expect(without.map(({ operationId }) => operationId)).toEqual([]);
  });
});

type Described = Record<string, { description: string } | undefined>;
