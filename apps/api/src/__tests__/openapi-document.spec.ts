import type { OpenAPIObject } from '@nestjs/swagger';
import { describe, expect, it } from 'vitest';
import { asDocumentedTypes, operationIdFor, withoutJsonSchema2020 } from '../openapi-document';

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
});

/**
 * The console sends `?acceptUnpushedWork=true` from a boolean, so the client's
 * type stays the one the route documents, not the schema's two literals.
 */
describe('asDocumentedTypes', () => {
  const documented = (schema: Record<string, unknown>) => {
    const paths = { '/x': { get: { parameters: [{ name: 'q', in: 'query', schema }] } } };
    asDocumentedTypes({ paths } as unknown as OpenAPIObject);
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
