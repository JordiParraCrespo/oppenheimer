import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { GUARD_FORBIDDEN, ProblemDetailsDto } from '@oppenheimer/backend-core';
import { cleanupOpenApiDoc } from 'nestjs-zod';
import { AuthErrors } from './auth/domain/auth.errors';

/**
 * The API's OpenAPI document, built one way for both readers: Swagger UI in
 * `main.ts` and `apps/api/openapi.json`, which the console's client is
 * generated from.
 */
export function createOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('Oppenheimer API')
    .setDescription('Oppenheimer REST API documentation')
    .setVersion('0.1.0')
    .addBearerAuth()
    .build();

  const handlers = new Map<string, Set<string>>();
  const document = SwaggerModule.createDocument(app, config, {
    operationIdFactory: (controller, method) => {
      const id = operationIdFor(controller, method);
      handlers.set(id, (handlers.get(id) ?? new Set()).add(`${controller}.${method}`));
      return id;
    },
    // Every error response references this schema (RFC 7807), so it must be in
    // the document even if a route documents its failures loosely.
    extraModels: [ProblemDetailsDto],
  });

  // Two handlers on one name would reach the client numbered (`list2`), and a
  // numbered function names nothing, so the document is refused instead.
  const collisions = [...handlers]
    .filter(([, named]) => named.size > 1)
    .map(([id, named]) => `  ${id}: ${[...named].join(', ')}`);
  if (collisions.length > 0) {
    // allow(plain-error): it stops the start or the build of the document, before any client
    throw new Error(
      `Operation ids name more than one handler; rename one of each:\n${collisions.join('\n')}`,
    );
  }
  // A Zod DTO describes itself to Swagger with markers of its own; this resolves them.
  const cleaned = withNullInEnums(
    withDescribedRefs(withoutJsonSchema2020(cleanupOpenApiDoc(document))),
  );
  return withGuardRefusals(asDocumentedTypes(cleaned));
}

/**
 * A 403 a route documents itself replaces the one its controller class gets
 * from `@ApiAuthProblemResponses`, so the guards' codes are put back beside it.
 * That decorator is also what writes the 401 with `AUTH_001`: a route open to
 * anyone may answer a 401 of its own, and has no guard to speak for.
 */
export function withGuardRefusals(document: OpenAPIObject): OpenAPIObject {
  for (const path of Object.values(document.paths)) {
    for (const operation of Object.values(path) as {
      responses?: Record<string, { description: string } | undefined>;
    }[]) {
      const { 401: unauthenticated, 403: forbidden } = operation.responses ?? {};
      if (!forbidden || !unauthenticated?.description.includes(AuthErrors.UNAUTHENTICATED.code))
        continue;
      if (forbidden.description.includes(GUARD_FORBIDDEN)) continue;
      forbidden.description = `${forbidden.description}\n\n${GUARD_FORBIDDEN}`;
    }
  }
  return document;
}

/**
 * The document is OpenAPI 3.0, and `cleanupOpenApiDoc` leaves three keywords in
 * the 2020-12 spelling Zod writes: an exclusive bound inside a query
 * parameter's array, which it converts at the top level only,
 * `contentEncoding`, which 3.0 does not know (`format` already says it), and
 * the `propertyNames` of a record that can be null.
 */
export function withoutJsonSchema2020<T>(value: T): T {
  if (Array.isArray(value)) return value.map(withoutJsonSchema2020) as T;
  if (typeof value !== 'object' || value === null) return value;

  const { contentEncoding, propertyNames, ...node } = value as Record<string, unknown>;
  // A property may be named like a keyword; only the keyword sits where a string, or a record, does.
  if (typeof contentEncoding === 'object') node.contentEncoding = contentEncoding;
  if (propertyNames !== undefined && !('additionalProperties' in node)) {
    node.propertyNames = propertyNames;
  }
  if (typeof node.exclusiveMinimum === 'number') {
    node.minimum = node.exclusiveMinimum;
    node.exclusiveMinimum = true;
  }
  if (typeof node.exclusiveMaximum === 'number') {
    node.maximum = node.exclusiveMaximum;
    node.exclusiveMaximum = true;
  }
  return Object.fromEntries(
    Object.entries(node).map(([key, child]) => [key, withoutJsonSchema2020(child)]),
  ) as T;
}

/**
 * A reader of OpenAPI 3.0 ignores everything beside a `$ref`, so a field that is
 * another schema with a description of its own holds the reference in `allOf`.
 */
export function withDescribedRefs<T>(value: T): T {
  if (Array.isArray(value)) return value.map(withDescribedRefs) as T;
  if (typeof value !== 'object' || value === null) return value;

  const { $ref, ...beside } = Object.fromEntries(
    Object.entries(value).map(([key, child]) => [key, withDescribedRefs(child)]),
  );
  if (typeof $ref !== 'string') return ($ref === undefined ? beside : { $ref, ...beside }) as T;
  return (Object.keys(beside).length === 0 ? { $ref } : { ...beside, allOf: [{ $ref }] }) as T;
}

/**
 * An `@ApiQuery` may document a parameter by the type a caller writes (a
 * comma-separated string, a boolean) where the schema reads another, and
 * Swagger lays it over the keywords the schema derived. Those that belong to
 * the schema's type, not the documented one, are dropped, or the document
 * would describe a string with items and a boolean that is one of two strings.
 */
export function asDocumentedTypes(document: OpenAPIObject): OpenAPIObject {
  for (const path of Object.values(document.paths)) {
    for (const operation of Object.values(path) as { parameters?: unknown[] }[]) {
      for (const parameter of operation.parameters ?? []) {
        const { schema } = parameter as { schema?: Record<string, unknown> };
        if (schema?.type === undefined) continue;
        if (schema.type !== 'array') {
          for (const keyword of ['items', 'minItems', 'maxItems']) delete schema[keyword];
        }
        if (schema.type === 'boolean') delete schema.enum;
      }
    }
  }
  return document;
}

/**
 * What an operation is called, and so what the client's function is called.
 *
 * A slice's controller, `<UseCase>HttpController`, holds one use case, and the
 * operation takes its name: `FindHostsHttpController` is `findHosts`. Any
 * other controller (`HealthProbeController`) names each operation by its method.
 */
export function operationIdFor(controller: string, method: string): string {
  const useCase = /^(\w+)HttpController$/.exec(controller)?.[1];
  if (!useCase) return method;
  return useCase.charAt(0).toLowerCase() + useCase.slice(1);
}

/**
 * A nullable enum lists null among its values, as OpenAPI 3.0 asks: `nullable`
 * widens the type and `enum` still narrows it, so a client generated from a
 * list without null never expects one. `@ApiProperty({ enum, nullable: true })`
 * leaves it out.
 */
export function withNullInEnums<T>(value: T): T {
  if (Array.isArray(value)) return value.map(withNullInEnums) as T;
  if (typeof value !== 'object' || value === null) return value;

  const node = Object.fromEntries(
    Object.entries(value).map(([key, child]) => [key, withNullInEnums(child)]),
  );
  if (node.nullable === true && Array.isArray(node.enum) && !node.enum.includes(null)) {
    node.enum = [...node.enum, null];
  }
  return node as T;
}
